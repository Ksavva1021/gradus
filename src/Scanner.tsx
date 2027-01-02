import { useEffect, useRef, useState } from 'react';
import { cleanCode } from './barcode';

/** Camera on top, typing underneath, because some codes are crumpled and some cameras are off. */
export function Scanner({ found }: { found: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null), done = useRef(false), [msg, setMsg] = useState('Starting the camera'), [typed, setTyped] = useState(''), cb = useRef(found); cb.current = found;
  useEffect(() => {
    let stop: (() => void) | undefined, gone = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
        const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
        const reader = new BrowserMultiFormatOneDReader(new Map<number, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]], [DecodeHintType.TRY_HARDER, true]]) as never, { delayBetweenScanAttempts: 120 });
        if (gone || !video.current) return;
        const c = await reader.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }, video.current, (r) => { const code = r && cleanCode(r.getText()); if (code && !done.current) { done.current = true; stop?.(); navigator.vibrate?.(60); cb.current(code); } });
        stop = () => c.stop(); if (gone || done.current) c.stop(); else setMsg('Hold the barcode inside the frame');
      } catch (e) { const n = (e as Error).name; setMsg(n === 'NotAllowedError' ? 'Gradus can’t use the camera. Allow it in your phone’s settings, or type the number below.' : n === 'NotFoundError' || (e as Error).message === 'none' ? 'No camera here. Type the number below.' : 'The camera didn’t start. Type the number below.'); }
    })();
    return () => { gone = true; stop?.(); };
  }, []);
  const code = cleanCode(typed), full = typed.replace(/\D/g, '').length;
  return <><div className="scan"><video ref={video} muted playsInline /><span /></div><p className="center muted small" role="status">{msg}</p>
    <form className="card" onSubmit={(e) => { e.preventDefault(); if (code) found(code); }}><label>Or type the number under the bars<input inputMode="numeric" value={typed} maxLength={18} onChange={(e) => setTyped(e.target.value)} /></label>{[8, 12, 13].includes(full) && !code && <p className="muted small">That isn’t a complete barcode yet. Check the digits.</p>}<button className="primary" disabled={!code}>Look it up</button></form></>;
}
