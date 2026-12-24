import type { RepairJob, UserProfile } from "@/lib/types";
import type { Firestore } from "firebase/firestore";
import { format, parseISO } from "date-fns";
import { es } from "date-fns/locale";
import { renderToString } from "react-dom/server";
import {
    buildRepairTrackingQrSvg,
    buildRepairTrackingUrl,
    syncPublicRepairTracking,
} from "@/lib/repair-tracking";
import { formatPhoneDisplay } from "@/lib/phone";
import {
    buildAllRepairTicketsEscPosPayload,
    buildBatchCustomerRepairEscPosPayload,
    buildCustomerRepairEscPosPayload,
    buildInternalRepairEscPosPayload,
    buildStickerRepairEscPosPayload,
    loadPrinterConfig,
    printTicketDirect,
} from "@/lib/escpos-printer";

type RepairTicketProps = {
    repairJob: RepairJob;
    businessName?: string;
    profile?: UserProfile | null;
    bcvRate?: number;
    parallelRate?: number;
    /** Firestore opcional para sincronizar la ficha pública antes de imprimir. */
    firestore?: Firestore;
    ownerUid?: string;
    /** SVG del QR precalculado para el ticket del cliente. */
    qrSvg?: string;
}

// SECCIÓN 1: NOTA DE ENTREGA (CLIENTE)
export function CustomerTicket({ repairJob, businessName, profile, bcvRate = 1, parallelRate = 1, qrSvg }: RepairTicketProps) {
    const total = repairJob.estimatedCost || 0;
    const abono = repairJob.amountPaid || 0;
    const saldo = Math.max(0, total - abono);
    const date = repairJob.createdAt ? parseISO(repairJob.createdAt) : new Date();
    const fecha = format(date, "dd/MM/yyyy HH:mm:ss", { locale: es });

    // USAR TASA DE REPOSICIÓN SI EL TRABAJO ES PROMO
    const appliedRate = repairJob.isPromo ? parallelRate : bcvRate;
    
    const totalBs = total * appliedRate;
    const saldoBs = saldo * appliedRate;

    const warranty = profile?.repairWarrantyPolicy || "4 DÍAS POR EL SERVICIO REALIZADO.";
    const pickup = profile?.repairPickupPolicy || "7 DÍAS MÁXIMO UNA VEZ NOTIFICADO. EL NEGOCIO NO SE HACE RESPONSABLE PASADO ESTE TIEMPO.";
    const disclaimer = profile?.repairDisclaimer || "NO NOS HACEMOS RESPONSABLES POR TELÉFONOS MOJADOS O QUE SUFRIERON CAÍDAS.";
    const showRate = profile?.showRateOnReceipt !== false;
    const showTerms = profile?.showTermsOnReceipt !== false;
    const showLogo = Boolean(profile?.showTicketLogo && profile?.ticketLogoUrl);

    return (
        <div className="ticket-body">
            <div className="text-center mb-2">
                {showLogo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={profile!.ticketLogoUrl}
                        alt="Logo del negocio"
                        className="ticket-logo max-w-[140px] max-h-[64px] object-contain mx-auto mb-1.5 grayscale contrast-125"
                    />
                )}
                <h3 className="business-title bold-header" style={{ fontSize: '12pt' }}>{businessName || 'COBRANZA ONLINE'}</h3>
                {profile?.businessRIF && (
                    <p className="meta-info text-[7pt] font-bold">RIF: {profile.businessRIF}</p>
                )}
                {profile?.businessAddress && (
                    <p className="meta-info text-[7pt] leading-tight">{profile.businessAddress}</p>
                )}
                {profile?.businessPhone && (
                    <p className="meta-info text-[7pt]">Tel: {formatPhoneDisplay(profile.businessPhone)}</p>
                )}
                <p className="ticket-type mt-1.5 bold-header" style={{ fontSize: '8pt' }}>ORDEN DE REPARACIÓN</p>
                <p className="meta-info">{repairJob.id}</p>
                <p className="meta-info">Fecha: {fecha}</p>
            </div>
            
            <div className="section-divider mt-2 mb-1"></div>
            
            <div className="details-section">
                <p className="section-subtitle text-center">DATOS DEL CLIENTE</p>
                <p className="meta-info"><span className="bold-header">Cliente:</span> {repairJob.customerName}</p>
                <p className="meta-info"><span className="bold-header">Documento:</span> {repairJob.customerID || 'N/A'}</p>
                <p className="meta-info"><span className="bold-header">Teléfono:</span> {formatPhoneDisplay(repairJob.customerPhone) || 'N/A'}</p>
                {repairJob.customerAddress && <p className="meta-info"><span className="bold-header">Dirección:</span> {repairJob.customerAddress}</p>}
                
                <div className="mt-2">
                    <p className="section-subtitle text-center">DETALLES DEL EQUIPO</p>
                    <p className="meta-info"><span className="bold-header">Equipo:</span> {[repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(" ").trim()}</p>
                    <p className="meta-info"><span className="bold-header">Falla:</span> {repairJob.reportedIssue}</p>
                </div>

                {repairJob.reservedParts && repairJob.reservedParts.length > 0 && (
                    <div className="mt-2">
                        <p className="section-subtitle text-center">REPUESTOS / SERVICIOS</p>
                        {repairJob.reservedParts.map((part, idx) => (
                            <p key={idx} className="meta-info text-[7pt]">
                                • {part.productName} 
                                {part.isWarranty && <span className="bold-header"> [GARANTÍA]</span>}
                                {part.isPromo && !part.isWarranty && <span className="bold-header"> [OFERTA]</span>}
                            </p>
                        ))}
                    </div>
                )}
            </div>

            <div className="billing-section mt-3 pt-1 border-t" style={{ borderTopStyle: 'dashed' }}>
                <div className="flex-row-between text-[8pt]">
                    <span>Costo estimado:</span>
                    <span>${total.toFixed(2)}</span>
                </div>
                <div className="flex-row-between text-[8pt]">
                    <span>Abono recibido:</span>
                    <span>${abono.toFixed(2)}</span>
                </div>
                <div className="flex-row-between total-row mt-1 bold-header" style={{ fontSize: '10pt' }}>
                    <span>SALDO PENDIENTE:</span>
                    <span>${saldo.toFixed(2)}</span>
                </div>
                
                {saldo > 0 && (
                    <div className="mt-1 flex-row-between text-[8pt] font-black">
                        <span>EQUIVALENTE EN BS:</span>
                        <span>Bs {saldoBs.toLocaleString('de-DE', { minimumFractionDigits: 2 })}</span>
                    </div>
                )}
            </div>

            {qrSvg && (
                <div className="tracking-qr mt-3">
                    <div
                        className="tracking-qr-svg"
                        dangerouslySetInnerHTML={{ __html: qrSvg }}
                    />
                    <p className="tracking-qr-caption">Escanea para ver el estado de tu equipo</p>
                    <p className="tracking-qr-code">{repairJob.id}</p>
                </div>
            )}

            {showTerms && (
                <div className="disclaimer-section mt-3 text-[6.5pt]">
                    <p className="text-center font-bold mb-1" style={{ fontSize: '8pt' }}>TÉRMINOS Y CONDICIONES</p>
                    <p className="policy-text"><span className="bold-header">GARANTÍA:</span> {warranty}</p>
                    <p className="policy-text"><span className="bold-header">RETIRO:</span> {pickup}</p>
                    <p className="mt-1 font-bold policy-text">{disclaimer}</p>
                    <p className="text-center uppercase mt-3 bold-header" style={{ fontSize: '8pt' }}>INDISPENSABLE PRESENTAR TICKET</p>
                </div>
            )}

            <div className="text-center mt-4 footer-thanks">
                <p className="bold-header text-[8pt]">¡GRACIAS POR SU CONFIANZA!</p>
                {showRate && (
                    <p className="meta-info text-[6pt] mt-1 italic">TASA REF: {appliedRate.toFixed(2)} Bs/$</p>
                )}
            </div>
        </div>
    );
}

// SECCIÓN 2: CONTROL INTERNO (NEGOCIO)
export function InternalTicket({ repairJob, bcvRate = 1, parallelRate = 1, profile }: RepairTicketProps) {
    const total = repairJob.estimatedCost || 0;
    const abono = repairJob.amountPaid || 0;
    const saldo = Math.max(0, total - abono);
    const date = repairJob.createdAt ? parseISO(repairJob.createdAt) : new Date();
    const fecha = format(date, "dd/MM/yyyy HH:mm:ss", { locale: es });
    
    const appliedRate = repairJob.isPromo ? parallelRate : bcvRate;
    const showRate = profile?.showRateOnReceipt !== false;

    return (
        <div className="ticket-body internal">
            <div className="text-center mb-2">
                <h3 className="section-header bold-header" style={{ fontSize: '10pt' }}>CONTROL INTERNO</h3>
                <p className="meta-info">{repairJob.id}</p>
                <p className="meta-info">{fecha}</p>
            </div>

            <div className="service-info mt-2">
                <p className="section-subtitle text-center border-b">DATOS DE SERVICIO</p>
                <p className="meta-info"><span className="bold-header">CLIENTE:</span> {repairJob.customerName}</p>
                <p className="meta-info"><span className="bold-header">EQUIPO:</span> {[repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(" ").trim()}</p>
                <p className="meta-info"><span className="bold-header">FALLA:</span> {repairJob.reportedIssue}</p>
                
                <div className="mt-3 p-2 border text-center" style={{ borderStyle: 'solid' }}>
                    <p className="bold-header" style={{ fontSize: '11pt' }}>SALDO: ${saldo.toFixed(2)}</p>
                    {showRate && (
                        <p className="text-[8pt] font-bold">Bs { (saldo * appliedRate).toLocaleString('de-DE', { minimumFractionDigits: 2 }) }</p>
                    )}
                </div>
            </div>

            <div className="signatures-container mt-10">
                <div className="signature-box" style={{ borderTop: '1px solid #000', paddingTop: '4px' }}>
                    <p className="bold-header text-[8pt]">FIRMA DEL CLIENTE</p>
                    <p className="text-[6pt] mt-1">ACEPTO TÉRMINOS Y RECIBO CONFORME</p>
                </div>
            </div>
        </div>
    );
}

// SECCIÓN 3: ETIQUETA DE EQUIPO (PEGATINA)
export function StickerTicket({ repairJob }: RepairTicketProps) {
    const total = repairJob.estimatedCost || 0;
    const abono = repairJob.amountPaid || 0;
    const saldo = Math.max(0, total - abono);

    return (
        <div className="sticker-body">
            <div className="sticker-border" style={{ border: '1.5px solid #000', padding: '4px' }}>
                <p className="sticker-id bold-header" style={{ fontSize: '12pt' }}>ID: {repairJob.id}</p>
                <p className="sticker-text bold-header" style={{ fontSize: '9pt' }}>{repairJob.customerName}</p>
                <p className="sticker-text" style={{ fontSize: '8pt' }}>{[repairJob.deviceMake, repairJob.deviceModel].filter(Boolean).join(" ").trim()}</p>
                
                <div className="sticker-issue-box mt-1 border py-1" style={{ borderStyle: 'solid' }}>
                    <p className="sticker-issue-text font-bold" style={{ fontSize: '7pt' }}>FALLA: {repairJob.reportedIssue}</p>
                </div>

                <div className="sticker-balance-row mt-1">
                    <p className="sticker-balance bold-header" style={{ fontSize: '11pt' }}>SALDO: ${saldo.toFixed(2)}</p>
                </div>
            </div>
        </div>
    );
}

const getPrintStyles = (leftMargin: number = 0) => `
    @media print {
        @page { margin: 0; size: auto; }
        body { margin: 0; padding: 0; visibility: visible !important; }
    }
    * { 
        -webkit-print-color-adjust: exact !important; 
        print-color-adjust: exact !important;
        box-sizing: border-box;
        border: none;
        margin: 0;
        padding: 0;
    }
    body { 
        font-family: 'Helvetica', 'Arial', sans-serif; 
        font-size: 8pt;
        line-height: 1.6;
        background-color: #fff; 
        color: #000 !important;
    }
    .ticket-container { 
        width: 52mm; 
        margin: 0; 
        padding: 5px 1mm;
        padding-left: ${leftMargin}mm;
    }
    .text-center { text-align: center; }
    .bold-header { font-weight: bold; }
    .flex-row-between { display: flex; justify-content: space-between; align-items: baseline; }
    .meta-info { font-size: 7pt; margin: 1px 0; }
    .section-subtitle { font-size: 7pt; font-weight: bold; text-transform: uppercase; margin-bottom: 2px; margin-top: 4px; }
    .details-section p { margin: 1px 0; }
    .signature-box { text-align: center; }
    .cut-line { 
        border-top: 1px dashed #000 !important; 
        margin: 15px 0; 
        height: 1px;
        width: 100%;
    }
    .policy-text {
        line-height: 1.4;
        margin-bottom: 3px;
    }
    .tracking-qr {
        text-align: center;
        page-break-inside: avoid;
        break-inside: avoid;
    }
    .tracking-qr-svg {
        display: flex;
        justify-content: center;
        align-items: center;
        margin: 2px auto 1px auto;
    }
    .tracking-qr-svg svg {
        width: 108px;
        height: 108px;
        display: block;
    }
    .tracking-qr-caption {
        font-size: 6.5pt;
        font-weight: bold;
        text-transform: uppercase;
        line-height: 1.3;
        margin-top: 1px;
    }
    .tracking-qr-code {
        font-family: 'Courier New', monospace;
        font-size: 6pt;
        font-weight: bold;
        letter-spacing: 0.06em;
        color: #000;
    }
    @media print {
        .tracking-qr-svg svg path[fill="#000000"],
        .tracking-qr-svg svg rect[fill="#000000"] {
            fill: #000000 !important;
        }
        .tracking-qr-svg svg path[stroke="#000000"] {
            stroke: #000000 !important;
        }
    }
    .mt-1 { margin-top: 2px; }
    .mt-2 { margin-top: 4px; }
    .mt-3 { margin-top: 6px; }
    .mt-4 { margin-top: 8px; }
    .mt-10 { margin-top: 25px; }
    .mb-1 { margin-bottom: 2px; }
    .mb-2 { margin-bottom: 4px; }
    .font-black { font-weight: 900; }
    .ticket-logo {
        display: block;
        max-width: 140px;
        max-height: 64px;
        object-fit: contain;
        margin: 0 auto 6px auto;
        filter: grayscale(100%) contrast(1.25);
    }
`;

function iframePrint(html: string, leftMargin: number = 0) {
    try {
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.bottom = '0';
        iframe.style.right = '0';
        iframe.style.width = '0px';
        iframe.style.height = '0px';
        iframe.style.border = 'none';
        iframe.style.opacity = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (doc) {
            doc.open();
            doc.write(`<html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"><style>${getPrintStyles(leftMargin)}</style></head><body><div class="ticket-container">${html}</div></body></html>`);
            doc.close();

            setTimeout(() => {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
                setTimeout(() => {
                    document.body.removeChild(iframe);
                }, 1500);
            }, 500);
        }
    } catch (e) {
        console.error("Print Error:", e);
    }
}

async function publishTrackingBeforePrint(props: RepairTicketProps): Promise<boolean> {
    if (props.profile?.showRepairQr === false || props.profile?.enableRepairs === false) {
        return false;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
        return false;
    }

    const ownerUid = props.ownerUid || props.profile?.uid;
    if (!props.firestore || !ownerUid) return false;

    for (let attempt = 0; attempt < 3; attempt += 1) {
        const syncResult = await syncPublicRepairTracking({
            firestore: props.firestore,
            ownerUid,
            profile: props.profile,
            repairJob: props.repairJob,
            requireOnline: true,
        });
        if (syncResult.ok) return true;
        if (!syncResult.ok) {
            console.warn("[RepairTicket] Seguimiento pendiente:", syncResult);
        }
        if (attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
    }

    return false;
}

export const handlePrintCustomerTicket = async (props: RepairTicketProps, onError: (message: string) => void) => {
    const qrEnabled =
        props.profile?.showRepairQr !== false &&
        props.profile?.enableRepairs !== false;

    let published = false;
    if (qrEnabled) {
        published = await publishTrackingBeforePrint(props);
        if (!published) {
            onError("No se pudo publicar el seguimiento. El ticket se imprimirá sin QR.");
        }
    }

    const printViaBrowser = async () => {
        try {
            const leftMargin = props.profile?.printLeftMargin || 0;
            const qrSvg = qrEnabled && published
                ? await buildRepairTrackingQrSvg(props.repairJob.id || "")
                : "";
            if (qrEnabled && published && !qrSvg) {
                onError("No se pudo generar el QR. El ticket se imprimirá sin código.");
            }
            const html = renderToString(<CustomerTicket {...props} qrSvg={qrSvg} />);
            iframePrint(html, leftMargin);
        } catch (e: any) {
            onError(e.message);
        }
    };

    const config = loadPrinterConfig();
    if (config.mode !== 'escpos') {
        void printViaBrowser();
        return;
    }

    const qrActive = qrEnabled && published;
    const trackingUrl =
        qrActive && props.repairJob.id
            ? buildRepairTrackingUrl(props.repairJob.id)
            : undefined;
    const payload = buildCustomerRepairEscPosPayload({
        ...props,
        qrEnabled: qrActive,
        qrUrl: trackingUrl,
        qrCaption: trackingUrl
            ? `Escanea para ver el estado de tu equipo: ${props.repairJob.id}`
            : undefined,
    });
    void printTicketDirect(payload, config)
        .then((res) => {
            if (!res.ok && res.fallback) {
                void printViaBrowser();
            }
        })
        .catch(() => {
            void printViaBrowser();
        });
};

export const handlePrintInternalTicket = (props: RepairTicketProps, onError: (message: string) => void) => {
    const printViaBrowser = () => {
        try {
            const leftMargin = props.profile?.printLeftMargin || 0;
            const html = renderToString(<InternalTicket {...props} />);
            iframePrint(html, leftMargin);
        } catch (e: any) {
            onError(e.message);
        }
    };

    const config = loadPrinterConfig();
    if (config.mode !== 'escpos') {
        printViaBrowser();
        return;
    }

    const payload = buildInternalRepairEscPosPayload(props);
    void printTicketDirect(payload, config)
        .then((res) => {
            if (!res.ok && res.fallback) {
                printViaBrowser();
            }
        })
        .catch(() => {
            printViaBrowser();
        });
};

export const handlePrintStickerTicket = (props: RepairTicketProps, onError: (message: string) => void) => {
    const printViaBrowser = () => {
        try {
            const leftMargin = props.profile?.printLeftMargin || 0;
            const html = renderToString(<StickerTicket {...props} />);
            iframePrint(html, leftMargin);
        } catch (e: any) {
            onError(e.message);
        }
    };

    const config = loadPrinterConfig();
    if (config.mode !== 'escpos') {
        printViaBrowser();
        return;
    }

    const payload = buildStickerRepairEscPosPayload({ repairJob: props.repairJob });
    void printTicketDirect(payload, config)
        .then((res) => {
            if (!res.ok && res.fallback) {
                printViaBrowser();
            }
        })
        .catch(() => {
            printViaBrowser();
        });
};

type BatchRepairTicketProps = {
    repairJobs: RepairJob[];
    businessName?: string;
    profile?: UserProfile | null;
    bcvRate?: number;
    parallelRate?: number;
    firestore?: Firestore;
    ownerUid?: string;
    qrSvg?: string;
};

// NOTA DE ENTREGA CONSOLIDADA (CLIENTE CON VARIOS EQUIPOS EN UN SOLO TICKET)
export function BatchCustomerTicket({ repairJobs, businessName, profile, bcvRate = 1, parallelRate = 1, qrSvg }: BatchRepairTicketProps) {
    if (repairJobs.length <= 1 && repairJobs[0]) {
        return (
            <CustomerTicket
                repairJob={repairJobs[0]}
                businessName={businessName}
                profile={profile}
                bcvRate={bcvRate}
                parallelRate={parallelRate}
                qrSvg={qrSvg}
            />
        );
    }

    const first = repairJobs[0];
    const date = first?.createdAt ? parseISO(first.createdAt) : new Date();
    const fecha = format(date, "dd/MM/yyyy HH:mm:ss", { locale: es });

    const total = repairJobs.reduce((sum, job) => sum + (job.estimatedCost || 0), 0);
    const abono = repairJobs.reduce((sum, job) => sum + (job.amountPaid || 0), 0);
    const saldo = Math.max(0, total - abono);
    const hasPromo = repairJobs.some((job) => job.isPromo);
    const appliedRate = hasPromo ? parallelRate : bcvRate;
    const saldoBs = saldo * appliedRate;

    const warranty = profile?.repairWarrantyPolicy || "4 DÍAS POR EL SERVICIO REALIZADO.";
    const pickup = profile?.repairPickupPolicy || "7 DÍAS MÁXIMO UNA VEZ NOTIFICADO. EL NEGOCIO NO SE HACE RESPONSABLE PASADO ESTE TIEMPO.";
    const disclaimer = profile?.repairDisclaimer || "NO NOS HACEMOS RESPONSABLES POR TELÉFONOS MOJADOS O QUE SUFRIERON CAÍDAS.";
    const showRate = profile?.showRateOnReceipt !== false;
    const showTerms = profile?.showTermsOnReceipt !== false;
    const showLogo = Boolean(profile?.showTicketLogo && profile?.ticketLogoUrl);

    return (
        <div className="ticket-body">
            <div className="text-center mb-2">
                {showLogo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={profile!.ticketLogoUrl}
                        alt="Logo del negocio"
                        className="ticket-logo max-w-[140px] max-h-[64px] object-contain mx-auto mb-1.5 grayscale contrast-125"
                    />
                )}
                <h3 className="business-title bold-header" style={{ fontSize: '12pt' }}>{businessName || 'COBRANZA ONLINE'}</h3>
                {profile?.businessRIF && (
                    <p className="meta-info text-[7pt] font-bold">RIF: {profile.businessRIF}</p>
                )}
                {profile?.businessAddress && (
                    <p className="meta-info text-[7pt] leading-tight">{profile.businessAddress}</p>
                )}
                {profile?.businessPhone && (
                    <p className="meta-info text-[7pt]">Tel: {formatPhoneDisplay(profile.businessPhone)}</p>
                )}
                <p className="ticket-type mt-1.5 bold-header" style={{ fontSize: '8pt' }}>ORDEN DE REPARACIÓN</p>
                <p className="meta-info bold-header">{repairJobs.length} EQUIPOS REGISTRADOS</p>
                <p className="meta-info">Fecha: {fecha}</p>
            </div>

            <div className="section-divider mt-2 mb-1"></div>

            <div className="details-section">
                <p className="section-subtitle text-center">DATOS DEL CLIENTE</p>
                <p className="meta-info"><span className="bold-header">Cliente:</span> {first?.customerName || ''}</p>
                <p className="meta-info"><span className="bold-header">Documento:</span> {first?.customerID || 'N/A'}</p>
                <p className="meta-info"><span className="bold-header">Teléfono:</span> {formatPhoneDisplay(first?.customerPhone) || 'N/A'}</p>
                {first?.customerAddress && <p className="meta-info"><span className="bold-header">Dirección:</span> {first.customerAddress}</p>}

                <div className="mt-2">
                    <p className="section-subtitle text-center">EQUIPOS RECIBIDOS ({repairJobs.length})</p>
                    {repairJobs.map((job, idx) => (
                        <div
                            key={job.id || idx}
                            style={{
                                borderTop: idx > 0 ? '1px dashed #000' : 'none',
                                paddingTop: idx > 0 ? '4px' : '0px',
                                marginTop: idx > 0 ? '4px' : '2px',
                            }}
                        >
                            <div className="flex-row-between meta-info">
                                <span className="bold-header">#{idx + 1} · {job.id}</span>
                                <span className="bold-header">${(job.estimatedCost || 0).toFixed(2)}</span>
                            </div>
                            <p className="meta-info"><span className="bold-header">Equipo:</span> {[job.deviceMake, job.deviceModel].filter(Boolean).join(" ").trim()}</p>
                            <p className="meta-info"><span className="bold-header">Falla:</span> {job.reportedIssue}</p>
                            {job.reservedParts && job.reservedParts.length > 0 && job.reservedParts.map((part, pIdx) => (
                                <p key={pIdx} className="meta-info text-[7pt]">
                                    • {part.productName}
                                    {part.isPromo && !part.isWarranty && <span className="bold-header"> [OFERTA]</span>}
                                </p>
                            ))}
                        </div>
                    ))}
                </div>
            </div>

            <div className="billing-section mt-3 pt-1 border-t" style={{ borderTopStyle: 'dashed' }}>
                <div className="flex-row-between text-[8pt]">
                    <span>Total estimado ({repairJobs.length}):</span>
                    <span>${total.toFixed(2)}</span>
                </div>
                <div className="flex-row-between text-[8pt]">
                    <span>Abono recibido:</span>
                    <span>${abono.toFixed(2)}</span>
                </div>
                <div className="flex-row-between total-row mt-1 bold-header" style={{ fontSize: '10pt' }}>
                    <span>SALDO PENDIENTE:</span>
                    <span>${saldo.toFixed(2)}</span>
                </div>

                {saldo > 0 && (
                    <div className="mt-1 flex-row-between text-[8pt] font-black">
                        <span>EQUIVALENTE EN BS:</span>
                        <span>Bs {saldoBs.toLocaleString('de-DE', { minimumFractionDigits: 2 })}</span>
                    </div>
                )}
            </div>

            {showTerms && (
                <div className="disclaimer-section mt-3 text-[6.5pt]">
                    <p className="text-center font-bold mb-1" style={{ fontSize: '8pt' }}>TÉRMINOS Y CONDICIONES</p>
                    <p className="policy-text"><span className="bold-header">GARANTÍA:</span> {warranty}</p>
                    <p className="policy-text"><span className="bold-header">RETIRO:</span> {pickup}</p>
                    <p className="mt-1 font-bold policy-text">{disclaimer}</p>
                    <p className="text-center uppercase mt-3 bold-header" style={{ fontSize: '8pt' }}>INDISPENSABLE PRESENTAR TICKET</p>
                </div>
            )}

            <div className="text-center mt-4 footer-thanks">
                <p className="bold-header text-[8pt]">¡GRACIAS POR SU CONFIANZA!</p>
                {showRate && (
                    <p className="meta-info text-[6pt] mt-1 italic">TASA REF: {appliedRate.toFixed(2)} Bs/$</p>
                )}
            </div>

            {qrSvg && (
                <div className="tracking-qr mt-3">
                    <div
                        className="tracking-qr-svg"
                        dangerouslySetInnerHTML={{ __html: qrSvg }}
                    />
                    <p className="tracking-qr-caption">
                        Escanea para ver el estado de tus {repairJobs.length} equipos
                    </p>
                    <p className="tracking-qr-code">{first?.id}</p>
                </div>
            )}
        </div>
    );
}

export const handlePrintBatchCustomerTicket = async (props: BatchRepairTicketProps, onError: (message: string) => void) => {
    if (!props.repairJobs.length) return;
    const qrEnabled =
        props.profile?.showRepairQr !== false &&
        props.profile?.enableRepairs !== false;
    const ownerUid = props.ownerUid || props.profile?.uid;
    const batchJobIds = props.repairJobs.length > 1
        ? Array.from(new Set(props.repairJobs.map((j) => j.id).filter((id): id is string => Boolean(id))))
        : undefined;
    const normalizedJobs = batchJobIds && batchJobIds.length > 1
        ? props.repairJobs.map((job) => ({
            ...job,
            batchJobIds: job.batchJobIds && job.batchJobIds.length >= batchJobIds.length ? job.batchJobIds : batchJobIds,
        }))
        : props.repairJobs;
    const first = normalizedJobs[0];

    let published = false;
    if (qrEnabled && normalizedJobs.length === 1) {
        published = await publishTrackingBeforePrint({
            repairJob: first,
            businessName: props.businessName,
            profile: props.profile,
            bcvRate: props.bcvRate,
            parallelRate: props.parallelRate,
            firestore: props.firestore,
            ownerUid: props.ownerUid,
        });
        if (!published) {
            onError("No se pudo publicar el seguimiento. El ticket se imprimirá sin QR.");
        }
    } else if (qrEnabled && props.firestore && ownerUid) {
        const results = await Promise.all(
            normalizedJobs.map((repairJob) =>
                syncPublicRepairTracking({
                    firestore: props.firestore!,
                    ownerUid,
                    profile: props.profile,
                    repairJob,
                    bcvRate: props.bcvRate,
                    parallelRate: props.parallelRate,
                    requireOnline: true,
                })
            )
        );
        published = results.some((r) => r.ok) && results[0]?.ok === true;
        if (!published) {
            onError("No se pudo publicar el seguimiento del lote. El ticket se imprimirá sin QR.");
        }
    }

    const qrActive = qrEnabled && published;

    const printViaBrowser = async () => {
        try {
            const leftMargin = props.profile?.printLeftMargin || 0;
            const qrSvg = qrActive
                ? await buildRepairTrackingQrSvg(first?.id || "")
                : "";
            if (qrActive && !qrSvg) {
                onError("No se pudo generar el QR. El ticket se imprimirá sin código.");
            }
            const html = renderToString(
                <BatchCustomerTicket {...props} repairJobs={normalizedJobs} qrSvg={qrSvg} />
            );
            iframePrint(html, leftMargin);
        } catch (e: any) {
            onError(e.message);
        }
    };

    const config = loadPrinterConfig();
    if (config.mode !== 'escpos') {
        void printViaBrowser();
        return;
    }

    const trackingCode = qrActive ? first?.id : undefined;
    const trackingUrl = trackingCode ? buildRepairTrackingUrl(trackingCode) : undefined;
    const payload = buildBatchCustomerRepairEscPosPayload({
        ...props,
        repairJobs: normalizedJobs,
        qrEnabled: qrActive,
        qrUrl: trackingUrl,
        qrCaption: trackingUrl
            ? normalizedJobs.length > 1
                ? `Escanea para ver tus ${normalizedJobs.length} equipos: ${trackingCode}`
                : `Escanea para ver el estado de tu equipo: ${trackingCode}`
            : undefined,
    });
    void printTicketDirect(payload, config)
        .then((res) => {
            if (!res.ok && res.fallback) {
                void printViaBrowser();
            }
        })
        .catch(() => {
            void printViaBrowser();
        });
};

export const handlePrintAllTickets = async (props: RepairTicketProps, onError: (message: string) => void) => {
    const qrEnabled =
        props.profile?.showRepairQr !== false &&
        props.profile?.enableRepairs !== false;

    let published = false;
    if (qrEnabled) {
        published = await publishTrackingBeforePrint(props);
        if (!published) {
            onError("No se pudo publicar el seguimiento. El ticket se imprimirá sin QR.");
        }
    }

    const printViaBrowser = async () => {
        try {
            const leftMargin = props.profile?.printLeftMargin || 0;
            const qrSvg = qrEnabled && published
                ? await buildRepairTrackingQrSvg(props.repairJob.id || "")
                : "";
            if (qrEnabled && published && !qrSvg) {
                onError("No se pudo generar el QR. El ticket se imprimirá sin código.");
            }
            const html = renderToString(
                <>
                    <CustomerTicket {...props} qrSvg={qrSvg} />
                    <div className="cut-line"></div>
                    <InternalTicket {...props} />
                    <div className="cut-line"></div>
                    <StickerTicket {...props} />
                </>
            );
            iframePrint(html, leftMargin);
        } catch (e: any) {
            onError(e.message);
        }
    };

    const config = loadPrinterConfig();
    if (config.mode !== 'escpos') {
        void printViaBrowser();
        return;
    }

    const qrActive = qrEnabled && published;
    const trackingUrl =
        qrActive && props.repairJob.id
            ? buildRepairTrackingUrl(props.repairJob.id)
            : undefined;
    const payload = buildAllRepairTicketsEscPosPayload({
        ...props,
        qrEnabled: qrActive,
        qrUrl: trackingUrl,
        qrCaption: trackingUrl
            ? `Escanea para ver el estado de tu equipo: ${props.repairJob.id}`
            : undefined,
    });
    void printTicketDirect(payload, config)
        .then((res) => {
            if (!res.ok && res.fallback) {
                void printViaBrowser();
            }
        })
        .catch(() => {
            void printViaBrowser();
        });
};