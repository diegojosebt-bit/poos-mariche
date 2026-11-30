export const LEGAL_VERSION = "2026-11";
export const LEGAL_UPDATED_LABEL = "Noviembre 2026";

export type LegalAccent = "blue" | "emerald";

export interface LegalDocument {
  id: "terms" | "privacy";
  number: 1 | 2;
  title: string;
  subtitle: string;
  filename: string;
  accent: LegalAccent;
  content: string;
}

export const TERMS_DOCUMENT: LegalDocument = {
  id: "terms",
  number: 1,
  title: "Términos y Condiciones de Uso, Licencia y Garantía",
  subtitle:
    "11 cláusulas: entrega digital, pago único, no reembolso, SENIAT, respaldos y límite de responsabilidad.",
  filename: "terminos-y-condiciones-cobranza-online.txt",
  accent: "blue",
  content: `DOCUMENTO 1: TÉRMINOS Y CONDICIONES DE USO, LICENCIA DE PAGO ÚNICO, ENTREGA Y GARANTÍA
Plataforma: Cobranza Online (cobranza.store)
Titular / Proveedor: Diego Badillo
Última actualización: Noviembre 2026

1. ACEPTACIÓN DEL ACUERDO
Al crear una cuenta, acceder, pagar una licencia o utilizar la plataforma web Cobranza Online (en adelante, "el Software" o "la Plataforma"), el usuario o comercio (en adelante, "el Licenciatario") acepta de forma expresa, plena y sin reservas todos los términos aquí establecidos. Si no está de acuerdo con alguna de estas cláusulas, deberá abstenerse de registrarse o utilizar el Software.

2. NATURALEZA DEL SOFTWARE Y ENTREGA DIGITAL
Cobranza Online es un software administrativo en la nube (SaaS) diseñado para la gestión interna de ventas, inventario, cuentas por cobrar (fiados), gastos y órdenes de reparación.
El Software se entrega de manera 100% digital mediante la habilitación de acceso a la plataforma web y la activación del plan contratado en la cuenta registrada por el Licenciatario. Se considerará formalmente entregado, recibido y aceptado en el momento exacto en que el Proveedor confirme el pago y active el plan o los cupos correspondientes en dicha cuenta.

3. LICENCIA DE PAGO ÚNICO, PAGOS Y POLÍTICA DE NO REEMBOLSO
3.1. Pago Único: El Licenciatario adquiere una licencia comercial no exclusiva, intransferible y revocable (en caso de incumplimiento) para utilizar la versión operativa del Software bajo las capacidades y límites del plan contratado (número de cajas simultáneas y cajeros), sin suscripciones mensuales obligatorias ni renovaciones recurrentes forzadas.
3.2. Verificación de Pagos: Todos los pagos realizados mediante los canales autorizados (Pago Móvil, transferencias bancarias, divisas o medios electrónicos acordados) están sujetos a verificación efectiva de fondos antes de la activación de la licencia.
3.3. Servicios y Ampliaciones Adicionales: El pago único cubre exclusivamente el plan adquirido. La ampliación de cajas o cajeros, desarrollo de módulos a medida, migraciones manuales de inventario, integraciones fiscales con terceros o soporte técnico presencial/dedicado fuera de garantía son opcionales y se cotizan por separado.
3.4. Política de No Reembolso: Por tratarse de un producto digital de activación inmediata cuyo funcionamiento puede ser evaluado previamente por el Licenciatario, una vez activada la licencia o el plan contratado, los pagos realizados no son reembolsables bajo ninguna circunstancia, salvo fallo técnico crítico, reproducible e imputable exclusivamente al Software que impida su uso esencial y no pueda ser corregido por el Proveedor en un plazo razonable.

4. USO JUSTO, INACTIVIDAD Y CONTINUIDAD DEL SERVICIO EN LA NUBE
4.1. Uso Justo: La licencia de pago único está destinada al uso comercial legítimo y normal de un solo establecimiento o comercio por cuenta. Queda prohibido el uso abusivo de recursos en la nube, automatizaciones masivas (bots/scraping), carga maliciosa de archivos o cualquier actividad que degrade el rendimiento de la Plataforma para otros usuarios.
4.2. Cuentas Inactivas: El Proveedor se reserva el derecho de archivar o depurar cuentas gratuitas, de prueba o cuentas sin ninguna actividad registrada durante un periodo continuo superior a doce (12) meses, previa notificación al correo registrado para que el Licenciatario descargue sus respaldos.
4.3. Continuidad Operativa: Aunque el Proveedor trabaja para mantener la Plataforma operativa de forma continua, en el eventual caso de cierre definitivo del servicio en la nube o cambios mayores de infraestructura, el Proveedor notificará al Licenciatario con al menos sesenta (60) días calendario de anticipación para que exporte íntegramente sus datos en formato Excel (.xlsx), dando por concluida la relación sin que esto genere derecho a indemnizaciones ni reembolsos.

5. AVISO FISCAL Y CUMPLIMIENTO TRIBUTARIO (SENIAT)
Cobranza Online es exclusivamente una herramienta administrativa y de control interno. El Software NO es una máquina fiscal, NO sustituye equipos fiscales homologados, NO emite facturas fiscales ni notas de débito/crédito con validez tributaria ante el SENIAT y NO reemplaza a una Imprenta Digital autorizada.
El cumplimiento de deberes formales, facturación fiscal, declaración de IVA, IGTF, retenciones y cualquier obligación contable o tributaria en la República Bolivariana de Venezuela (o en el país donde opere el comercio) es responsabilidad única y exclusiva del Licenciatario.

6. TASAS DE CAMBIO Y CÁLCULOS COMERCIALES
Las tasas de cambio mostradas o sincronizadas en el Software (incluyendo tasa BCV de referencia o tasa de reposición configurada manualmente) tienen carácter estrictamente referencial y operativo. El Licenciatario es el único responsable de verificar sus precios, márgenes de ganancia, impuestos y tasas antes de cerrar cualquier venta o presupuesto.

7. PROPIEDAD DE LOS DATOS Y RESPONSABILIDAD DE RESPALDOS
Toda la información comercial registrada (productos, ventas, clientes, reparaciones y reportes) pertenece al Licenciatario. Si bien la Plataforma emplea infraestructura en la nube con controles de seguridad, ningún sistema informático está 100% exento de fallas, borrados accidentales por el usuario o incidentes de terceros.
El Licenciatario asume la obligación de descargar y resguardar copias de seguridad periódicas de su información mediante las herramientas de exportación (.xlsx) disponibles en la sección de Respaldo del Software.

8. PERIFÉRICOS, NAVEGADORES Y CONECTIVIDAD
La compatibilidad con impresoras térmicas (58mm/80mm por navegador, USB/Serial o Bluetooth), lectores de códigos de barras, dispositivos móviles y sistemas operativos depende del hardware, drivers y navegadores utilizados por el Licenciatario (se recomienda Google Chrome o Microsoft Edge actualizados). El Proveedor no garantiza el funcionamiento con periféricos defectuosos, navegadores obsoletos ni conexiones a internet inestables.

9. PROHIBICIONES Y SEGURIDAD DE LA CUENTA
Queda estrictamente prohibido revender, alquilar, sublicenciar o compartir una misma licencia entre distintos comercios no autorizados, intentar ingeniería inversa, eludir límites de cajas/cajeros o vulnerar la seguridad del Software. El incumplimiento faculta al Proveedor a suspender o cancelar la cuenta de forma inmediata sin derecho a reembolso.
El Licenciatario es el único responsable de la custodia de su contraseña, de su PIN maestro de administrador y de las acciones, descuentos, anulaciones o cobros realizados por sus empleados o cajeros dentro de la cuenta.

10. GARANTÍA Y LIMITACIÓN ESTRICTA DE RESPONSABILIDAD
El Software se proporciona "TAL CUAL" ("AS IS") y "SEGÚN DISPONIBILIDAD" ("AS AVAILABLE"). El Proveedor garantiza la corrección razonable de errores técnicos propios de la Plataforma mediante actualizaciones de mantenimiento.
En la máxima medida permitida por la ley, el Proveedor NO será responsable bajo ningún concepto por:
- Pérdidas económicas, lucro cesante, pérdida de ventas, pérdida de inventario o daños indirectos o consecuenciales.
- Multas, sanciones, cierres o reparos fiscales impuestos por el SENIAT u otros organismos públicos.
- Interrupciones causadas por fallas eléctricas, proveedores de internet, o caídas de infraestructura de terceros (Google Cloud / Firebase / Vercel).
- Errores humanos, manipulaciones, fraudes o robos cometidos por cajeros, técnicos o terceros con acceso autorizado o negligente a la cuenta.
- Pérdida de datos derivada de la falta de respaldos propios por parte del Licenciatario.
En cualquier supuesto excepcional en que se llegase a determinar responsabilidad legal del Proveedor, dicha responsabilidad quedará estrictamente limitada, como tope máximo total, al monto efectivamente pagado por el Licenciatario por su licencia de uso.

11. MODIFICACIONES Y JURISDICCIÓN
El Proveedor podrá actualizar estos Términos cuando incorpore nuevas funcionalidades o ajustes operativos, publicando la versión vigente dentro del apartado Legal de la Plataforma. El uso continuado del Software implica la aceptación de la versión vigente.
Este acuerdo se rige por las leyes de la República Bolivariana de Venezuela. Para cualquier controversia que no pueda resolverse de forma amistosa, las partes eligen como domicilio especial la ciudad de Caracas.

Contacto y soporte: diegojosebt@gmail.com`,
};

export const PRIVACY_DOCUMENT: LegalDocument = {
  id: "privacy",
  number: 2,
  title: "Política de Privacidad y Manejo de Datos",
  subtitle:
    "7 cláusulas: datos recopilados, aislamiento en la nube, responsabilidad sobre clientes y eliminación.",
  filename: "politica-de-privacidad-cobranza-online.txt",
  accent: "emerald",
  content: `DOCUMENTO 2: POLÍTICA DE PRIVACIDAD Y MANEJO DE DATOS
Plataforma: Cobranza Online (cobranza.store)
Titular / Proveedor: Diego Badillo
Última actualización: Noviembre 2026

1. DATOS QUE RECOPILAMOS
Para prestar el servicio de gestión comercial, Cobranza Online recopila y almacena únicamente la información necesaria que el Licenciatario proporciona de forma voluntaria:
- Datos de acceso y cuenta: correo electrónico, credenciales de autenticación cifradas e identificadores internos de sesión/caja.
- Datos del negocio: nombre comercial, RIF o identificación fiscal, teléfono, dirección, logotipo opcional y configuraciones operativas.
- Datos operativos del comercio: catálogo de productos, precios, movimientos de inventario, registros de ventas, gastos, cuentas por cobrar y órdenes de reparación.
- Datos de terceros registrados por el comercio: nombres, documentos, teléfonos o detalles de equipos que el Licenciatario introduce sobre sus propios clientes y cajeros.

2. FINALIDAD DEL TRATAMIENTO Y NO COMERCIALIZACIÓN
Toda la información recopilada se utiliza exclusivamente para operar la cuenta del Licenciatario, sincronizar sus cajas, emitir comprobantes internos y brindar soporte técnico cuando el usuario lo solicite.
El Proveedor NO vende, alquila, cede ni comercializa bajo ningún concepto las bases de datos, listas de clientes ni cifras de ventas del Licenciatario a terceros o competidores.

3. RESPONSABILIDAD DEL COMERCIO SOBRE DATOS DE SUS CLIENTES
El Proveedor actúa únicamente como encargado técnico del almacenamiento en la nube. El Licenciatario es el único titular y responsable legal de los datos personales de sus clientes y empleados que ingrese en el Software.
En particular, cuando el comercio emita tickets, comprobantes o utilice funciones de consulta de estado de reparaciones (como códigos QR o enlaces de seguimiento), el Licenciatario es responsable de no registrar datos sensibles innecesarios (tales como contraseñas de desbloqueo de equipos, claves bancarias o información confidencial) en campos visibles para el cliente.

4. INFRAESTRUCTURA EN LA NUBE, ALMACENAMIENTO LOCAL Y SERVICIOS EXTERNOS
4.1. Infraestructura Cloud: Los datos se almacenan en servicios de nube con cifrado en tránsito (HTTPS/TLS) y aislamiento lógico por cuenta de usuario.
4.2. Almacenamiento Local del Navegador: Para mejorar la velocidad operativa y recordar preferencias de cada caja (como configuración de impresora térmica, formato de etiquetas o borradores temporales), el Software utiliza almacenamiento local del navegador (localStorage), sin rastreadores publicitarios de terceros.
4.3. Consultas Externas: El Software realiza consultas mínimas a servicios externos únicamente cuando resultan necesarias para su funcionamiento, como la obtención referencial de la tasa oficial BCV.

5. SEGURIDAD DE CREDENCIALES Y SESIONES
La Plataforma implementa medidas técnicas razonables para proteger el acceso a las cuentas. Sin embargo, ningún sistema conectado a internet es invulnerable. El Licenciatario es responsable de utilizar contraseñas seguras, resguardar su PIN maestro de administrador, cerrar sesión en equipos compartidos y mantener sus dispositivos libres de malware.

6. EXPORTACIÓN, CONSERVACIÓN Y ELIMINACIÓN DE DATOS
El Licenciatario puede exportar su inventario y configuraciones en cualquier momento desde el módulo de Respaldo.
Si el Licenciatario desea solicitar la eliminación definitiva de su cuenta y de los datos asociados, podrá hacerlo escribiendo desde el correo registrado al canal de soporte indicado al final de este documento. Una vez confirmada la identidad del titular, los datos serán eliminados en un plazo razonable, tras lo cual no podrán recuperarse.

7. ACTUALIZACIONES Y CONTACTO
Esta Política de Privacidad puede actualizarse periódicamente para reflejar mejoras técnicas o normativas. La versión vigente estará siempre disponible para lectura y descarga dentro de Configuración → Legal.

Canal oficial de privacidad y soporte: diegojosebt@gmail.com`,
};

export const LEGAL_DOCUMENTS: LegalDocument[] = [
  TERMS_DOCUMENT,
  PRIVACY_DOCUMENT,
];

/**
 * Descarga el documento como .txt codificado en UTF-8 con BOM.
 * El BOM permite que Windows/Notepad detecten los acentos y la Ñ correctamente.
 */
export function downloadLegalDocumentTxt(doc: LegalDocument): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return;
  }

  const blob = new Blob(["\uFEFF", doc.content], {
    type: "text/plain;charset=utf-8",
  });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = objectUrl;
  anchor.download = doc.filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
