import React, { useCallback, useEffect, useRef, useState } from 'react';

type Props = {
  running: boolean;
  port?: number;
  onDisconnect?: () => void;
};

const keySym = (key: string): number | null => {
  const known: Record<string, number> = {
    Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Escape: 0xff1b,
    Insert: 0xff63, Delete: 0xffff, Home: 0xff50, End: 0xff57,
    PageUp: 0xff55, PageDown: 0xff56, ArrowLeft: 0xff51,
    ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54,
    Shift: 0xffe1, Control: 0xffe3, Alt: 0xffe9, Meta: 0xffeb,
    CapsLock: 0xffe5, ' ': 0x20,
    F1: 0xffbe, F2: 0xffbf, F3: 0xffc0, F4: 0xffc1, F5: 0xffc2,
    F6: 0xffc3, F7: 0xffc4, F8: 0xffc5, F9: 0xffc6, F10: 0xffc7,
    F11: 0xffc8, F12: 0xffc9,
  };
  if (key in known) return known[key];
  if (key.length === 1) return key.charCodeAt(0);
  return null;
};

const SOFT_KEY_ROWS = [
  ['Escape', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'],
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', 'Backspace'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'Enter'],
  ['Shift', 'z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/'],
  ['Control', 'Alt', 'Meta', ' ', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'],
];

const SOFT_KEY_LABELS: Record<string, string> = {
  Escape: 'Esc', Backspace: '⌫', Enter: '↵', Shift: '⇧',
  Control: 'Ctrl', Alt: 'Alt', Meta: 'Win', ' ': 'مسافة',
  ArrowLeft: '←', ArrowDown: '↓', ArrowUp: '↑', ArrowRight: '→',
};

export const GharbVncConsole: React.FC<Props> = ({ running, port = 5700, onDisconnect }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keyboardInputRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const dimensionsRef = useRef({ width: 0, height: 0 });
  const firstFrameReceivedRef = useRef(false);
  const pointerMaskRef = useRef(0);
  const [status, setStatus] = useState('بانتظار تشغيل الآلة الافتراضية');
  const [connected, setConnected] = useState(false);
  const [screenSize, setScreenSize] = useState('');
  const [keyboardVisible, setKeyboardVisible] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(orientation: portrait)').matches,
  );
  const [fullScreen, setFullScreen] = useState(false);
  const heldSoftKeysRef = useRef(new Set<string>());

  useEffect(() => {
    if (!running) {
      setConnected(false);
      firstFrameReceivedRef.current = false;
      setStatus('الآلة الافتراضية متوقفة');
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;
    let retryDelay = 750;
    let activeSocket: WebSocket | null = null;

    const connect = () => {
      if (disposed) return;
      let handshake = 0;
      let buffer = new Uint8Array(0);
      firstFrameReceivedRef.current = false;
      let disconnectReason = '';
      const socket = new WebSocket(`ws://127.0.0.1:${port}`);
      socket.binaryType = 'arraybuffer';
      activeSocket = socket;
      socketRef.current = socket;
      const connectionTimeout = window.setTimeout(() => {
        if (socket.readyState === WebSocket.CONNECTING) {
          disconnectReason = 'انتهت مهلة الاتصال بمنفذ شاشة GHARB؛ ستتم إعادة المحاولة';
          socket.close();
        }
      }, 6000);

    const send = (bytes: Uint8Array) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      // WebSocket.send requires an ArrayBuffer-backed BufferSource in newer
      // TypeScript DOM typings; copy to a definite ArrayBuffer so a
      // Uint8Array<ArrayBufferLike> (which may reference SharedArrayBuffer)
      // is never passed directly.
      const payload = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(payload).set(bytes);
      socket.send(payload);
    };
    const take = (count: number): Uint8Array | null => {
      if (buffer.length < count) return null;
      const result = buffer.slice(0, count);
      buffer = buffer.slice(count);
      return result;
    };
    const requestFrame = (incremental = 1) => {
      const { width, height } = dimensionsRef.current;
      if (!width || !height) return;
      const message = new Uint8Array(10);
      const view = new DataView(message.buffer);
      message[0] = 3;
      message[1] = incremental;
      view.setUint16(2, 0, false);
      view.setUint16(4, 0, false);
      view.setUint16(6, width, false);
      view.setUint16(8, height, false);
      send(message);
    };
    const setPixelFormatAndEncodings = () => {
      const pixel = new Uint8Array(20);
      const pv = new DataView(pixel.buffer);
      pixel[0] = 0;
      pixel[4] = 32;
      pixel[5] = 24;
      pixel[6] = 0;
      pixel[7] = 1;
      pv.setUint16(8, 255, false);
      pv.setUint16(10, 255, false);
      pv.setUint16(12, 255, false);
      pixel[14] = 16;
      pixel[15] = 8;
      pixel[16] = 0;
      send(pixel);

      const encodings = new Uint8Array(8);
      const ev = new DataView(encodings.buffer);
      encodings[0] = 2;
      ev.setUint16(2, 1, false);
      ev.setInt32(4, 0, false); // Raw framebuffer rectangles.
      send(encodings);
    };
    const serverInit = (message: Uint8Array) => {
      const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
      const width = view.getUint16(0, false);
      const height = view.getUint16(2, false);
      dimensionsRef.current = { width, height };
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = width;
        canvas.height = height;
      }
      setScreenSize(`${width} × ${height}`);
      retryDelay = 750;
      setConnected(true);
      setStatus('اتصال RFB جاهز؛ بانتظار أول صورة من شاشة Windows...');
      setPixelFormatAndEncodings();
      requestFrame(0);
    };

    const parseMessages = () => {
      let keepParsing = true;
      while (keepParsing && !disposed) {
        if (handshake === 0) {
          const version = take(12);
          if (!version) return;
          if (new TextDecoder().decode(version).slice(0, 3) !== 'RFB') {
            setStatus('رد خادم العرض ليس بروتوكول RFB');
            socket.close();
            return;
          }
          send(new TextEncoder().encode('RFB 003.008\n'));
          handshake = 1;
        } else if (handshake === 1) {
          const countBytes = take(1);
          if (!countBytes) return;
          const count = countBytes[0];
          const types = take(count);
          if (!types) {
            buffer = new Uint8Array([...countBytes, ...buffer]);
            return;
          }
          if (count === 0 || !types.includes(1)) {
            setStatus('خادم VNC يطلب مصادقة غير مدعومة');
            socket.close();
            return;
          }
          send(new Uint8Array([1])); // Security type: None (loopback only).
          handshake = 2;
        } else if (handshake === 2) {
          const result = take(4);
          if (!result) return;
          if (new DataView(result.buffer).getUint32(0, false) !== 0) {
            setStatus('رفض خادم VNC اتصال العرض');
            socket.close();
            return;
          }
          send(new Uint8Array([1])); // Shared desktop session.
          handshake = 3;
        } else if (handshake === 3) {
          const header = take(24);
          if (!header) return;
          const nameLength = new DataView(header.buffer).getUint32(20, false);
          const name = take(nameLength);
          if (!name) {
            buffer = new Uint8Array([...header, ...buffer]);
            return;
          }
          serverInit(header);
          handshake = 4;
        } else {
          // RFB messages may arrive in separate WebSocket events. Once the current
          // buffer is consumed, wait for the next event instead of treating
          // buffer[0] (undefined) as an invalid server message and closing VNC.
          if (buffer.length === 0) return;
          const messageType = buffer[0];
          if (messageType === 0) {
            if (buffer.length < 4) return;
            const rectCount = new DataView(buffer.buffer, buffer.byteOffset).getUint16(2, false);
            let offset = 4;
            const rectangles: Array<{ x: number; y: number; width: number; height: number; bytes: Uint8Array }> = [];
            let desktopSize: { width: number; height: number } | null = null;
            for (let i = 0; i < rectCount; i++) {
              if (buffer.length < offset + 12) return;
              const view = new DataView(buffer.buffer, buffer.byteOffset + offset);
              const x = view.getUint16(0, false);
              const y = view.getUint16(2, false);
              const width = view.getUint16(4, false);
              const height = view.getUint16(6, false);
              const encoding = view.getInt32(8, false);
              offset += 12;
              if (encoding === -223) {
                desktopSize = { width, height };
              } else if (encoding === 0) {
                const bytesNeeded = width * height * 4;
                if (buffer.length < offset + bytesNeeded) return;
                rectangles.push({ x, y, width, height, bytes: buffer.slice(offset, offset + bytesNeeded) });
                offset += bytesNeeded;
              } else if (encoding !== -224) {
                setStatus(`ترميز شاشة غير مدعوم: ${encoding}`);
                socket.close();
                return;
              }
            }
            buffer = buffer.slice(offset);
            if (desktopSize) {
              dimensionsRef.current = desktopSize;
              const canvas = canvasRef.current;
              if (canvas) {
                canvas.width = desktopSize.width;
                canvas.height = desktopSize.height;
              }
              setScreenSize(`${desktopSize.width} × ${desktopSize.height}`);
            }
            const canvas = canvasRef.current;
            const context = canvas?.getContext('2d');
            if (context) {
              for (const rect of rectangles) {
                const rgba = new Uint8ClampedArray(rect.bytes.length);
                for (let p = 0; p < rect.bytes.length; p += 4) {
                  rgba[p] = rect.bytes[p + 2];
                  rgba[p + 1] = rect.bytes[p + 1];
                  rgba[p + 2] = rect.bytes[p];
                  rgba[p + 3] = 255;
                }
                context.putImageData(new ImageData(rgba, rect.width, rect.height), rect.x, rect.y);
              }
            }
            if (rectangles.length > 0 && !firstFrameReceivedRef.current) {
              firstFrameReceivedRef.current = true;
              setStatus('وصل أول إطار من شاشة Windows إلى GHARB.');
            }
            requestFrame(1);
          } else if (messageType === 1) {
            if (buffer.length < 6) return;
            const colors = new DataView(buffer.buffer, buffer.byteOffset).getUint16(4, false);
            const bytesNeeded = 6 + colors * 6;
            if (buffer.length < bytesNeeded) return;
            buffer = buffer.slice(bytesNeeded);
          } else if (messageType === 2) {
            buffer = buffer.slice(1); // Bell.
          } else if (messageType === 3) {
            if (buffer.length < 8) return;
            const length = new DataView(buffer.buffer, buffer.byteOffset).getUint32(4, false);
            if (buffer.length < 8 + length) return;
            buffer = buffer.slice(8 + length);
          } else {
            setStatus(`رسالة RFB غير متوقعة: ${messageType}`);
            socket.close();
            return;
          }
        }
      }
    };

    socket.onopen = () => {
      window.clearTimeout(connectionTimeout);
      setStatus('اتصل GHARB بمنفذ العرض؛ جارٍ تفاوض RFB...');
    };
    socket.onmessage = event => {
      if (disposed || !(event.data instanceof ArrayBuffer)) return;
      const incoming = new Uint8Array(event.data);
      const combined = new Uint8Array(buffer.length + incoming.length);
      combined.set(buffer);
      combined.set(incoming, buffer.length);
      buffer = combined;
      try { parseMessages(); } catch (error) {
        disconnectReason = error instanceof Error ? error.message : 'تعذّر تحليل تدفق شاشة VNC';
        setStatus(disconnectReason);
        socket.close();
      }
    };
    socket.onerror = () => {
      disconnectReason = 'تعذّر الاتصال بشاشة GHARB المحلية؛ ستتم إعادة المحاولة';
      setStatus(disconnectReason);
    };
    socket.onclose = () => {
      window.clearTimeout(connectionTimeout);
      if (disposed) return;
      setConnected(false);
      setStatus(disconnectReason || 'انقطع اتصال شاشة GHARB؛ جارٍ إعادة الاتصال تلقائيًا');
      if (socketRef.current === socket) socketRef.current = null;
      onDisconnect?.();
      const delay = retryDelay;
      retryDelay = Math.min(retryDelay * 2, 5000);
      reconnectTimer = window.setTimeout(connect, delay);
    };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      activeSocket?.close();
      socketRef.current = null;
    };
  }, [running, port, onDisconnect]);

  const sendPointer = useCallback((event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const socket = socketRef.current;
    if (!canvas || !socket || socket.readyState !== WebSocket.OPEN) return;
    const { width, height } = dimensionsRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(width - 1, Math.floor((event.clientX - rect.left) * width / rect.width)));
    const y = Math.max(0, Math.min(height - 1, Math.floor((event.clientY - rect.top) * height / rect.height)));
    const message = new Uint8Array(6);
    const view = new DataView(message.buffer);
    message[0] = 5;
    message[1] = pointerMaskRef.current;
    view.setUint16(2, x, false);
    view.setUint16(4, y, false);
    socket.send(message);
  }, []);

  const sendKey = useCallback((key: string, down: boolean) => {
    const socket = socketRef.current;
    const symbol = keySym(key);
    if (!socket || socket.readyState !== WebSocket.OPEN || symbol === null) return;
    const message = new Uint8Array(8);
    const view = new DataView(message.buffer);
    message[0] = 4;
    message[1] = down ? 1 : 0;
    view.setUint32(4, symbol, false);
    socket.send(message);
  }, []);

  const pressSoftKey = useCallback((key: string) => {
    if (heldSoftKeysRef.current.has(key)) return;
    heldSoftKeysRef.current.add(key);
    sendKey(key, true);
  }, [sendKey]);

  const releaseSoftKey = useCallback((key: string) => {
    if (!heldSoftKeysRef.current.delete(key)) return;
    sendKey(key, false);
  }, [sendKey]);

  useEffect(() => () => {
    heldSoftKeysRef.current.forEach(key => sendKey(key, false));
    heldSoftKeysRef.current.clear();
  }, [sendKey]);

  return (
    <section
      className={fullScreen
        ? 'fixed inset-0 z-[10000] rounded-none border-0 bg-slate-950 p-2 sm:p-3 flex flex-col min-h-0 overflow-hidden'
        : 'rounded-2xl border border-slate-200 bg-slate-950 p-3 sm:p-4 flex flex-col gap-3 min-h-[420px]'}
      style={fullScreen ? { height: '100dvh', paddingBottom: 'max(8px, env(safe-area-inset-bottom))' } : undefined}
    >
      <div className="flex items-center justify-between gap-2 text-white shrink-0">
        <div className="min-w-0">
          <div className="font-bold">شاشة Windows الافتراضية</div>
          <div className="text-xs text-slate-400 mt-1 truncate">
            {status}{screenSize ? ` · ${screenSize}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setKeyboardVisible(value => !value)}
            className="rounded-lg bg-sky-700 hover:bg-sky-600 px-2.5 py-2 text-xs text-white"
          >
            {keyboardVisible ? 'إخفاء المفاتيح' : 'لوحة المفاتيح'}
          </button>
          <button
            type="button"
            onClick={() => keyboardInputRef.current?.focus()}
            className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2.5 py-2 text-xs text-white"
          >
            لوحة الهاتف
          </button>
          <button
            type="button"
            onClick={() => setFullScreen(value => !value)}
            className="rounded-lg bg-slate-700 hover:bg-slate-600 px-2.5 py-2 text-xs text-white"
          >
            {fullScreen ? 'تصغير' : 'ملء الشاشة'}
          </button>
          <span className={connected ? 'rounded-full bg-emerald-500/20 px-2.5 py-1 text-xs text-emerald-300' : 'rounded-full bg-amber-500/20 px-2.5 py-1 text-xs text-amber-200'}>
            {connected ? 'متصل' : 'غير متصل'}
          </span>
        </div>
      </div>

      <div className={keyboardVisible
        ? 'flex-1 min-h-[150px] basis-1/2 flex items-center justify-center overflow-hidden rounded-lg bg-black touch-none'
        : 'flex-1 min-h-[240px] flex items-center justify-center overflow-auto rounded-lg bg-black touch-none'}
      >
        <canvas
          ref={canvasRef}
          tabIndex={0}
          aria-label="شاشة الكمبيوتر الافتراضي GHARB"
          className="block max-w-full max-h-full w-auto h-auto mx-auto outline-none touch-none"
          onPointerDown={event => {
            event.currentTarget.focus();
            event.currentTarget.setPointerCapture(event.pointerId);
            pointerMaskRef.current = event.button === 2 ? 4 : 1;
            sendPointer(event);
          }}
          onPointerMove={sendPointer}
          onPointerUp={event => {
            pointerMaskRef.current = 0;
            sendPointer(event);
          }}
          onPointerCancel={event => {
            pointerMaskRef.current = 0;
            sendPointer(event);
          }}
          onContextMenu={event => event.preventDefault()}
          onKeyDown={event => {
            if (keySym(event.key) !== null) {
              event.preventDefault();
              sendKey(event.key, true);
            }
          }}
          onKeyUp={event => {
            if (keySym(event.key) !== null) {
              event.preventDefault();
              sendKey(event.key, false);
            }
          }}
        />
      </div>

      {keyboardVisible && (
        <div className="shrink-0 basis-[42%] min-h-[190px] max-h-[48dvh] overflow-y-auto rounded-xl border border-slate-700 bg-[#111827] p-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-xs font-bold text-slate-200">لوحة مفاتيح Windows باللمس</span>
            <span className="text-[10px] text-slate-400">تعمل مباشرة مع Windows</span>
          </div>
          {SOFT_KEY_ROWS.map((row, rowIndex) => (
            <div key={rowIndex} className="flex items-stretch justify-center gap-1">
              {row.map(key => (
                <button
                  key={key}
                  type="button"
                  onPointerDown={event => {
                    event.preventDefault();
                    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
                    pressSoftKey(key);
                  }}
                  onPointerUp={event => {
                    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
                    releaseSoftKey(key);
                  }}
                  onPointerCancel={() => releaseSoftKey(key)}
                  onLostPointerCapture={() => releaseSoftKey(key)}
                  className={`h-9 sm:h-10 min-w-0 flex-1 rounded-md border border-slate-600 bg-slate-700 hover:bg-sky-700 active:bg-sky-600 text-white text-[11px] sm:text-xs font-semibold touch-none select-none ${key === ' ' ? 'flex-[4]' : ['Control','Alt','Meta','Shift','Backspace','Enter'].includes(key) ? 'flex-[1.45]' : ''}`}
                  aria-label={SOFT_KEY_LABELS[key] || key}
                >
                  {SOFT_KEY_LABELS[key] || key.toUpperCase()}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      <input
        ref={keyboardInputRef}
        aria-label="إدخال لوحة مفاتيح Windows الافتراضية"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="h-px w-px opacity-0 absolute -z-10"
        onKeyDown={event => {
          if (keySym(event.key) !== null) {
            event.preventDefault();
            sendKey(event.key, true);
          }
        }}
        onKeyUp={event => {
          if (keySym(event.key) !== null) {
            event.preventDefault();
            sendKey(event.key, false);
          }
        }}
        onChange={event => {
          const value = event.currentTarget.value;
          for (const character of value) {
            sendKey(character, true);
            sendKey(character, false);
          }
          event.currentTarget.value = '';
        }}
      />
      <p className="text-[10px] sm:text-xs text-slate-400 shrink-0">
        المس شاشة Windows للنقر والسحب. لوحة المفاتيح المدمجة ترسل المفاتيح مباشرة إلى Windows؛ ويمكن استخدام لوحة الهاتف للكتابة بالعربية.
      </p>
    </section>
  );
};
