"use client";

import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import type { ActiveOperator, AppSettings, UserProfile } from '@/lib/types';
import {
  OWNER_OPERATOR_ID,
  buildCashierOperator,
  buildOwnerOperator,
  hasCashierSystemActive,
} from '@/lib/cashiers';
import { getOrCreateDeviceId } from '@/lib/device-session';

const ACTIVE_OPERATOR_KEY = 'mm_active_operator_id';
const OWNER_PROOF_KEY = 'mm_owner_session_proof';
const REGISTER_NAME_KEY = 'mm_register_name';

/**
 * Huella síncrona de sesión de dueño ligada al `uid`, al `securityPin` vigente
 * y al `deviceId`. Si alguien fuerza `mm_active_operator_id = 'owner'` desde
 * storage o si el dueño cambia su PIN desde otro equipo, la huella deja de
 * coincidir y se exige el PIN nuevamente.
 */
function computeOwnerSessionProof(
  uid: string | undefined,
  securityPin: string | undefined,
  deviceId: string,
): string {
  const input = `mm_owner_v1:${uid || ''}:${securityPin || ''}:${deviceId}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i & 0xff) << 3);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

/**
 * DashboardContext - Almacén de Memoria Global (RAM Cache) + Operador Activo
 * Blindaje de Infraestructura: Evita lecturas redundantes a Firestore.
 */

type DashboardContextType = {
  dataCache: Record<string, any[] | null>;
  setCachedData: (key: string, data: any[] | null) => void;
  updateCachedItem: (id: string, partialData: any) => void;
  removeCachedItem: (id: string) => void;
  addItemToCache: (collectionPathPart: string, item: any) => void;

  // Blindaje Financiero: Un solo estado de settings para toda la App
  settings: AppSettings | null;
  setSettings: (settings: AppSettings | null) => void;

  // Blindaje de Perfil: Un solo listener para evitar lecturas de perfil duplicadas
  profile: UserProfile | null;
  setProfile: (profile: UserProfile | null) => void;

  // Operador activo en esta caja (Dueño o Cajero seleccionado con PIN)
  activeOperator: ActiveOperator | null;
  selectOperator: (operator: ActiveOperator, securityPinOverride?: string) => void;
  clearActiveOperator: () => void;
  isOperatorPromptOpen: boolean;
  setIsOperatorPromptOpen: (open: boolean) => void;
  registerName: string;
  setRegisterName: (name: string) => void;

  // Modo Supervisor (Dueño monitoreando en vivo mientras el cupo de caja está ocupado por cajero)
  isSupervisorMode: boolean;
  setIsSupervisorMode: (value: boolean) => void;
  supervisorRegisterHolder: string | null;
  setSupervisorRegisterHolder: (holder: string | null) => void;

  // Gestión de Seguridad PIN (compatibilidad Modo Gerente)
  isSecurityUnlocked: boolean;
  unlockSecurity: () => void;
  lockSecurity: () => void;

  // Slots de barra superior unificada (para acciones contextuales como POS)
  desktopTopBarHost: HTMLDivElement | null;
  setDesktopTopBarHost: (el: HTMLDivElement | null) => void;
  mobileTopBarHost: HTMLDivElement | null;
  setMobileTopBarHost: (el: HTMLDivElement | null) => void;
};

const DashboardContext = createContext<DashboardContextType | undefined>(undefined);

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const [dataCache, setDataCache] = useState<Record<string, any[] | null>>({});
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeOperator, setActiveOperator] = useState<ActiveOperator | null>(null);
  const [isOperatorPromptOpen, setIsOperatorPromptOpen] = useState(false);
  const [isSupervisorMode, setIsSupervisorMode] = useState(false);
  const [supervisorRegisterHolder, setSupervisorRegisterHolder] = useState<string | null>(null);
  const [registerName, setRegisterNameState] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem(REGISTER_NAME_KEY) || localStorage.getItem(REGISTER_NAME_KEY) || 'Caja Principal';
    }
    return 'Caja Principal';
  });
  const [desktopTopBarHost, setDesktopTopBarHost] = useState<HTMLDivElement | null>(null);
  const [mobileTopBarHost, setMobileTopBarHost] = useState<HTMLDivElement | null>(null);
  const [isSecurityUnlocked, setIsSecurityUnlocked] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('mm_security_unlocked') === 'true';
    }
    return false;
  });

  const setRegisterName = useCallback((name: string) => {
    const clean = name.trim() || 'Caja Principal';
    setRegisterNameState(clean);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(REGISTER_NAME_KEY, clean);
        localStorage.setItem(REGISTER_NAME_KEY, clean);
      } catch {}
    }
  }, []);

  const selectOperator = useCallback((operator: ActiveOperator, securityPinOverride?: string) => {
    setActiveOperator(operator);
    setIsOperatorPromptOpen(false);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(ACTIVE_OPERATOR_KEY, operator.id);
        if (operator.isOwner) {
          // Seguridad: nunca persistir rol de dueño en localStorage entre reinicios del navegador.
          localStorage.removeItem(ACTIVE_OPERATOR_KEY);
          const deviceId = getOrCreateDeviceId();
          const effectivePin = securityPinOverride !== undefined ? securityPinOverride : profile?.securityPin;
          sessionStorage.setItem(
            OWNER_PROOF_KEY,
            computeOwnerSessionProof(profile?.uid, effectivePin, deviceId),
          );
          sessionStorage.setItem('mm_security_unlocked', 'true');
        } else {
          localStorage.setItem(ACTIVE_OPERATOR_KEY, operator.id);
          sessionStorage.removeItem(OWNER_PROOF_KEY);
          sessionStorage.removeItem('mm_security_unlocked');
        }
      } catch {}
    }
    setIsSecurityUnlocked(operator.isOwner);
  }, [profile?.uid, profile?.securityPin]);

  const clearActiveOperator = useCallback(() => {
    setActiveOperator(null);
    setIsSupervisorMode(false);
    setSupervisorRegisterHolder(null);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(ACTIVE_OPERATOR_KEY);
        localStorage.removeItem(ACTIVE_OPERATOR_KEY);
        sessionStorage.removeItem(OWNER_PROOF_KEY);
        sessionStorage.removeItem('mm_security_unlocked');
      } catch {}
    }
    setIsSecurityUnlocked(false);
  }, []);

  // Sincroniza operador activo en tiempo real cuando llega o cambia `profile`
  useEffect(() => {
    if (!profile) return;

    // Si este equipo fue revocado explícitamente desde el panel, no restaurar ningún operador
    const deviceId = getOrCreateDeviceId();
    if (profile.revokedSessions?.[deviceId]) {
      setActiveOperator(null);
      setIsSupervisorMode(false);
      setSupervisorRegisterHolder(null);
      return;
    }

    // Sin cajeros activos: el dueño opera directamente sin pantalla intermedia.
    if (!hasCashierSystemActive(profile)) {
      const owner = buildOwnerOperator(profile);
      setActiveOperator((prev) =>
        prev && prev.isOwner && prev.name === owner.name ? prev : owner
      );
      return;
    }

    const sessionStoredId =
      typeof window !== 'undefined' ? sessionStorage.getItem(ACTIVE_OPERATOR_KEY) : null;
    const localStoredId =
      typeof window !== 'undefined' ? localStorage.getItem(ACTIVE_OPERATOR_KEY) : null;

    // Nunca restaurar 'owner' desde localStorage; solo desde sessionStorage con prueba válida.
    if (sessionStoredId === OWNER_OPERATOR_ID) {
      const storedProof = typeof window !== 'undefined' ? sessionStorage.getItem(OWNER_PROOF_KEY) : null;
      const expectedProof = computeOwnerSessionProof(profile.uid, profile.securityPin, deviceId);
      if (storedProof && storedProof === expectedProof && Boolean(profile.securityPin?.trim())) {
        const owner = buildOwnerOperator(profile);
        setActiveOperator((prev) =>
          prev && prev.isOwner && prev.name === owner.name ? prev : owner
        );
        setIsSecurityUnlocked(true);
        return;
      }
      clearActiveOperator();
      return;
    }

    const storedId = sessionStoredId || (localStoredId && localStoredId !== OWNER_OPERATOR_ID ? localStoredId : null);

    if (!storedId) {
      setActiveOperator(null);
      return;
    }

    // Buscar cajero activo y refrescar sus permisos en vivo
    const matched = (profile.cashiers || []).find((c) => c.id === storedId && c.active);
    if (matched) {
      setActiveOperator(buildCashierOperator(matched));
      setIsSecurityUnlocked(false);
    } else {
      // El cajero fue pausado o eliminado: pedir nuevo operador inmediatamente
      clearActiveOperator();
    }
  }, [profile, clearActiveOperator]);

  const unlockSecurity = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('mm_security_unlocked', 'true');
    }
    setIsSecurityUnlocked(true);
  }, []);

  const lockSecurity = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('mm_security_unlocked');
    }
    setIsSecurityUnlocked(false);
  }, []);

  const setCachedData = useCallback((key: string, data: any[] | null) => {
    setDataCache((prev) => {
      if (prev[key] === data) return prev;
      return { ...prev, [key]: data };
    });
  }, []);

  const addItemToCache = useCallback((collectionPathPart: string, item: any) => {
    setDataCache((prev) => {
      const nextCache = { ...prev };
      let hasChanged = false;

      Object.keys(nextCache).forEach((key) => {
        if (key.includes(collectionPathPart)) {
          const list = nextCache[key];
          if (Array.isArray(list)) {
            if (!list.find((existing) => existing.id === item.id)) {
              nextCache[key] = [item, ...list];
              hasChanged = true;
            }
          }
        }
      });

      return hasChanged ? nextCache : prev;
    });
  }, []);

  const updateCachedItem = useCallback((id: string, partialData: any) => {
    setDataCache((prev) => {
      const nextCache = { ...prev };
      let hasChanged = false;

      Object.keys(nextCache).forEach((key) => {
        const list = nextCache[key];
        if (Array.isArray(list)) {
          const index = list.findIndex((item) => item.id === id);
          if (index !== -1) {
            const newList = [...list];
            newList[index] = { ...newList[index], ...partialData };
            nextCache[key] = newList;
            hasChanged = true;
          }
        }
      });

      return hasChanged ? nextCache : prev;
    });
  }, []);

  const removeCachedItem = useCallback((id: string) => {
    setDataCache((prev) => {
      const nextCache = { ...prev };
      let hasChanged = false;

      Object.keys(nextCache).forEach((key) => {
        const list = nextCache[key];
        if (Array.isArray(list)) {
          const newList = list.filter((item) => item.id !== id);
          if (newList.length !== list.length) {
            nextCache[key] = newList;
            hasChanged = true;
          }
        }
      });

      return hasChanged ? nextCache : prev;
    });
  }, []);

  return (
    <DashboardContext.Provider
      value={{
        dataCache,
        setCachedData,
        updateCachedItem,
        removeCachedItem,
        addItemToCache,
        settings,
        setSettings,
        profile,
        setProfile,
        activeOperator,
        selectOperator,
        clearActiveOperator,
        isOperatorPromptOpen,
        setIsOperatorPromptOpen,
        registerName,
        setRegisterName,
        isSupervisorMode,
        setIsSupervisorMode,
        supervisorRegisterHolder,
        setSupervisorRegisterHolder,
        isSecurityUnlocked,
        unlockSecurity,
        lockSecurity,
        desktopTopBarHost,
        setDesktopTopBarHost,
        mobileTopBarHost,
        setMobileTopBarHost,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboardStore() {
  const context = useContext(DashboardContext);
  if (context === undefined) {
    throw new Error('useDashboardStore must be used within a DashboardProvider');
  }
  return context;
}
