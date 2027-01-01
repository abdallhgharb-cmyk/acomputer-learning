import React, { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { useSimulatorStore } from '../../store/useSimulatorStore';

interface KeyDef {
  id: string;
  en: string;
  ar: string;
  shiftEn?: string;
  width?: string;
  special?: boolean;
}

const FN_ROW: KeyDef[] = [
  { id: 'Escape', en: 'Esc', ar: 'Esc', special: true },
  ...Array.from({ length: 12 }, (_, i) => ({
    id: `F${i + 1}`,
    en: `F${i + 1}`,
    ar: `F${i + 1}`,
    special: true,
  })),
  { id: 'Delete', en: 'Del', ar: 'Del', special: true },
];

const ROW_1: KeyDef[] = [
  { id: '1', en: '1', ar: '١', shiftEn: '!' },
  { id: '2', en: '2', ar: '٢', shiftEn: '@' },
  { id: '3', en: '3', ar: '٣', shiftEn: '#' },
  { id: '4', en: '4', ar: '٤', shiftEn: '$' },
  { id: '5', en: '5', ar: '٥', shiftEn: '%' },
  { id: '6', en: '6', ar: '٦', shiftEn: '^' },
  { id: '7', en: '7', ar: '٧', shiftEn: '&' },
  { id: '8', en: '8', ar: '٨', shiftEn: '*' },
  { id: '9', en: '9', ar: '٩', shiftEn: '(' },
  { id: '0', en: '0', ar: '٠', shiftEn: ')' },
  { id: '-', en: '-', ar: '-', shiftEn: '_' },
  { id: '=', en: '=', ar: '=', shiftEn: '+' },
  { id: 'Backspace', en: 'Backspace', ar: 'مسح', width: 'flex-[1.8]', special: true },
];

const ROW_2: KeyDef[] = [
  { id: 'Tab', en: 'Tab', ar: 'Tab', width: 'flex-[1.3]', special: true },
  { id: 'q', en: 'Q', ar: 'ض' },
  { id: 'w', en: 'W', ar: 'ص' },
  { id: 'e', en: 'E', ar: 'ث' },
  { id: 'r', en: 'R', ar: 'ق' },
  { id: 't', en: 'T', ar: 'ف' },
  { id: 'y', en: 'Y', ar: 'غ' },
  { id: 'u', en: 'U', ar: 'ع' },
  { id: 'i', en: 'I', ar: 'ه' },
  { id: 'o', en: 'O', ar: 'خ' },
  { id: 'p', en: 'P', ar: 'ح' },
  { id: '[', en: '[', ar: 'ج' },
  { id: ']', en: ']', ar: 'د' },
];

const ROW_3: KeyDef[] = [
  { id: 'a', en: 'A', ar: 'ش' },
  { id: 's', en: 'S', ar: 'س' },
  { id: 'd', en: 'D', ar: 'ي' },
  { id: 'f', en: 'F', ar: 'ب' },
  { id: 'g', en: 'G', ar: 'ل' },
  { id: 'h', en: 'H', ar: 'ا' },
  { id: 'j', en: 'J', ar: 'ت' },
  { id: 'k', en: 'K', ar: 'ن' },
  { id: 'l', en: 'L', ar: 'م' },
  { id: ';', en: ';', ar: 'ك' },
  { id: "'", en: "'", ar: 'ط' },
  { id: 'Enter', en: 'Enter', ar: 'إدخال', width: 'flex-[1.8]', special: true },
];

const ROW_4: KeyDef[] = [
  { id: 'Shift', en: 'Shift', ar: 'Shift', width: 'flex-[1.6]', special: true },
  { id: 'z', en: 'Z', ar: 'ئ' },
  { id: 'x', en: 'X', ar: 'ء' },
  { id: 'c', en: 'C', ar: 'ؤ' },
  { id: 'v', en: 'V', ar: 'ر' },
  { id: 'b', en: 'B', ar: 'لا' },
  { id: 'n', en: 'N', ar: 'ى' },
  { id: 'm', en: 'M', ar: 'ة' },
  { id: ',', en: ',', ar: 'و' },
  { id: '.', en: '.', ar: 'ز' },
  { id: '/', en: '/', ar: 'ظ' },
];

export const VirtualKeyboard: React.FC = () => {
  const language = useSimulatorStore((s) => s.language);
  const keyboardLang = useSimulatorStore((s) => s.hardware.keyboardLang);
  const brightness = useSimulatorStore((s) => s.hardware.screenBrightness ?? 100);
  const volume = useSimulatorStore((s) => s.hardware.volume);
  const isMuted = useSimulatorStore((s) => s.hardware.isMuted);
  const wifiConnected = useSimulatorStore((s) => s.desktop.wifiConnected);
  const setScreenBrightness = useSimulatorStore((s) => s.setScreenBrightness);
  const setVolume = useSimulatorStore((s) => s.setVolume);
  const toggleMute = useSimulatorStore((s) => s.toggleMute);
  const toggleWifi = useSimulatorStore((s) => s.toggleWifi);
  const openApp = useSimulatorStore((s) => s.openApp);
  const toggleTaskView = useSimulatorStore((s) => s.toggleTaskView);
  const minimizeAllWindows = useSimulatorStore((s) => s.minimizeAllWindows);
  const activeModifiers = useSimulatorStore((s) => s.activeVirtualModifiers);
  const toggleModifier = useSimulatorStore((s) => s.toggleModifier);
  const toggleKeyboardLang = useSimulatorStore((s) => s.toggleKeyboardLang);
  const triggerVirtualKey = useSimulatorStore((s) => s.triggerVirtualKey);
  const triggerShortcutAction = useSimulatorStore((s) => s.triggerShortcutAction);
  const enterBiosSetup = useSimulatorStore((s) => s.enterBiosSetup);
  const exitBiosSetup = useSimulatorStore((s) => s.exitBiosSetup);
  const bootPhase = useSimulatorStore((s) => s.boot.powerPhase);
  const biosOpen = useSimulatorStore((s) => s.boot.biosSetupOpen);

  const [pressedHostKey, setPressedHostKey] = useState<string | null>(null);
  const [fnActive, setFnActive] = useState(false);

  // Listen to real physical keyboard events too
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      const lower = e.key.toLowerCase();
      setPressedHostKey(lower);

      if (e.key === 'F2' && bootPhase === 'bios') {
        e.preventDefault();
        enterBiosSetup();
        return;
      }
      if (e.key === 'F10' && bootPhase === 'bios' && biosOpen) {
        e.preventDefault();
        exitBiosSetup();
        return;
      }

      if (bootPhase === 'desktop') {
        if ((e.altKey && e.shiftKey) || (e.metaKey && e.key === ' ')) {
          e.preventDefault();
          toggleKeyboardLang();
          return;
        }
        if (e.metaKey && lower === 'e') {
          e.preventDefault();
          openApp('explorer', { folderId: 'folder_this_pc' });
          return;
        }
        if (e.metaKey && lower === 'i') {
          e.preventDefault();
          openApp('settings');
          return;
        }
        if (e.ctrlKey && e.shiftKey && lower === 'escape') {
          e.preventDefault();
          openApp('taskmgr');
          return;
        }
        if (e.altKey && e.key === 'Tab') {
          e.preventDefault();
          toggleTaskView();
          return;
        }
        if (e.metaKey && lower === 'd') {
          e.preventDefault();
          minimizeAllWindows();
          return;
        }
        if (e.metaKey && lower === 'r') {
          e.preventDefault();
          triggerShortcutAction('run');
          return;
        }
        if (e.key === 'F5') {
          e.preventDefault();
          triggerShortcutAction('refresh');
          return;
        }
        if ((e.ctrlKey || e.metaKey) && !e.altKey) {
          if (lower === 's') {
            e.preventDefault();
            triggerShortcutAction('save');
            return;
          }
          if (lower === 'r') {
            e.preventDefault();
            triggerShortcutAction('refresh');
            return;
          }
          if (!isInput) {
            if (lower === 'c') {
              e.preventDefault();
              triggerShortcutAction('copy');
              return;
            }
            if (lower === 'x') {
              e.preventDefault();
              triggerShortcutAction('cut');
              return;
            }
            if (lower === 'v') {
              e.preventDefault();
              triggerShortcutAction('paste');
              return;
            }
            if (lower === 'a') {
              e.preventDefault();
              triggerShortcutAction('selectAll');
              return;
            }
            if (lower === 'z') {
              e.preventDefault();
              triggerShortcutAction('undo');
              return;
            }
          } else if (['c', 'v', 'z', 'a', 'x'].includes(lower)) {
            triggerShortcutAction(
              lower === 'c'
                ? 'copy'
                : lower === 'v'
                ? 'paste'
                : lower === 'z'
                ? 'undo'
                : lower === 'x'
                ? 'cut'
                : 'selectAll',
            );
          }
        }
        if (e.key === 'Delete' && !isInput) {
          e.preventDefault();
          triggerShortcutAction(e.shiftKey ? 'permDelete' : 'delete');
          return;
        }
      }

      // If lock screen is active and user isn't typing in AI chat box, route numbers directly
      if (bootPhase === 'lock' && !isInput) {
        if (/^[0-9]$/.test(e.key) || e.key === 'Backspace' || e.key === 'Enter') {
          triggerVirtualKey(e.key);
        }
      }
    };

    const onKeyUp = () => {
      setPressedHostKey(null);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [biosOpen, bootPhase, enterBiosSetup, exitBiosSetup, minimizeAllWindows, openApp, toggleKeyboardLang, toggleTaskView, triggerShortcutAction, triggerVirtualKey]);

  const handleFunctionKey = (key: string) => {
    if (!fnActive || !/^F([1-9]|1[0-2])$/.test(key)) {
      triggerVirtualKey(key);
      return;
    }
    switch (key) {
      case 'F5':
        toggleWifi();
        break;
      case 'F6':
        setScreenBrightness(Math.max(5, brightness - 10));
        break;
      case 'F7':
        setScreenBrightness(Math.min(100, brightness + 10));
        break;
      case 'F10':
        toggleMute();
        break;
      case 'F11':
        setVolume(Math.max(0, volume - 10));
        break;
      case 'F12':
        setVolume(Math.min(100, volume + 10));
        break;
      default:
        triggerVirtualKey(key);
    }
    setFnActive(false);
  };

  const handleKeyPress = (k: KeyDef) => {
    if (/^F([1-9]|1[0-2])$/.test(k.id)) {
      handleFunctionKey(k.id);
      return;
    }
    if (k.id === 'Shift') {
      toggleModifier('shift');
      return;
    }
    if (k.special) {
      triggerVirtualKey(k.id);
      return;
    }
    let output: string;
    if (keyboardLang === 'ar' && !activeModifiers.ctrl) {
      // Keep digits ASCII 0-9 for PIN/numbers usability while displaying Arabic letter legends
      output = /^[0-9]$/.test(k.id) ? k.id : k.ar;
    } else {
      output = activeModifiers.shift ? k.shiftEn || k.en : k.id;
    }
    triggerVirtualKey(output);
    if (activeModifiers.shift) toggleModifier('shift');
  };

  const renderKey = (k: KeyDef) => {
    const isModifierActive =
      (k.id === 'Shift' && activeModifiers.shift) ||
      (k.id === 'Ctrl' && activeModifiers.ctrl) ||
      (k.id === 'Alt' && activeModifiers.alt);
    const isPressed = pressedHostKey === k.id.toLowerCase();

    return (
      <button
        key={k.id}
        type="button"
        onClick={() => handleKeyPress(k)}
        className={`${k.width || 'flex-1'} h-10 sm:h-12 rounded-lg border text-sm sm:text-base font-extrabold flex flex-col items-center justify-center select-none transition-colors touch-manipulation ${
          isModifierActive || isPressed
            ? 'bg-sky-600 border-sky-300 text-white shadow'
            : k.special
            ? 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700'
            : 'bg-slate-900/95 border-slate-600/90 text-white hover:bg-slate-800'
        }`}
      >
        <span className="leading-none">
          {keyboardLang === 'ar'
            ? k.ar
            : activeModifiers.shift && k.shiftEn
            ? k.shiftEn
            : k.en}
        </span>
        {!k.special && keyboardLang === 'ar' && (
          <span className="text-[10px] text-sky-300 font-semibold leading-none mt-0.5">{k.en}</span>
        )}
      </button>
    );
  };

  return (
    <div
      dir="ltr"
      className="w-full min-w-0 bg-[#111722] border border-slate-700/80 rounded-xl p-2 sm:p-3 space-y-2 select-none [backface-visibility:hidden]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1 text-xs text-slate-300">
        <span className="font-medium">
          {language === 'ar'
            ? 'لوحة المفاتيح الكاملة + اختصارات ويندوز السريعة'
            : 'Full Keyboard & Windows Shortcuts'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { label: 'Win+R', action: 'run' },
              { label: 'Ctrl+A', action: 'selectAll' },
              { label: 'Ctrl+C', action: 'copy' },
              { label: 'Ctrl+X', action: 'cut' },
              { label: 'Ctrl+V', action: 'paste' },
              { label: 'Ctrl+S', action: 'save' },
              { label: 'Ctrl+Z', action: 'undo' },
              { label: 'Ctrl+R', action: 'refresh' },
              { label: 'Shift+Del', action: 'permDelete' },
            ] as const
          ).map((sc) => (
            <button
              key={sc.label}
              type="button"
              onClick={() => triggerShortcutAction(sc.action)}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-sky-700 border border-slate-700 text-slate-100 font-mono-tabular text-[11px] font-semibold transition-colors"
            >
              {sc.label}
            </button>
          ))}
          <button
            type="button"
            onClick={toggleKeyboardLang}
            className="px-2.5 py-1 rounded bg-sky-600/25 border border-sky-400/60 text-sky-200 font-bold flex items-center gap-1"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{keyboardLang.toUpperCase()}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[11px] sm:text-xs">
        <button type="button" onClick={() => setScreenBrightness(Math.max(5, brightness - 10))} className="min-h-10 rounded-lg border border-slate-600 bg-slate-800 text-white font-bold">سطوع −</button>
        <button type="button" onClick={() => setScreenBrightness(Math.min(100, brightness + 10))} className="min-h-10 rounded-lg border border-slate-600 bg-slate-800 text-white font-bold">سطوع +</button>
        <button type="button" onClick={() => setVolume(Math.max(0, volume - 10))} className="min-h-10 rounded-lg border border-slate-600 bg-slate-800 text-white font-bold">الصوت −</button>
        <button type="button" onClick={() => setVolume(Math.min(100, volume + 10))} className="min-h-10 rounded-lg border border-slate-600 bg-slate-800 text-white font-bold">الصوت +</button>
        <button type="button" onClick={toggleMute} className="min-h-10 rounded-lg border border-slate-600 bg-slate-800 text-white font-bold">{isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}</button>
        <button type="button" onClick={toggleWifi} className="min-h-10 rounded-lg border border-sky-500/70 bg-sky-950 text-sky-100 font-bold">{wifiConnected ? 'Wi-Fi تشغيل' : 'Wi-Fi إيقاف'}</button>
      </div>

      <div className="overflow-x-auto os-scroll pb-1">
        <div className="w-full min-w-0 space-y-1.5 sm:space-y-2">
          {/* Function Keys Row */}
          <div className="overflow-x-auto os-scroll"><div className="flex gap-1 min-w-[560px]">{FN_ROW.map(renderKey)}</div></div>
          <div className="flex gap-1 sm:gap-1.5">{ROW_1.map(renderKey)}</div>
          <div className="flex gap-1 sm:gap-1.5">{ROW_2.map(renderKey)}</div>
          <div className="flex gap-1 sm:gap-1.5">{ROW_3.map(renderKey)}</div>
          <div className="flex gap-1 sm:gap-1.5">{ROW_4.map(renderKey)}</div>

          {/* Bottom Modifier & Space Row */}
          <div className="flex gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => setFnActive((v) => !v)}
              className={fnActive ? "flex-1 h-10 sm:h-12 rounded-lg border text-sm sm:text-base font-extrabold bg-sky-600 border-sky-300 text-white" : "flex-1 h-10 sm:h-12 rounded-lg border text-sm sm:text-base font-extrabold bg-slate-800 border-slate-600 text-slate-100"}
            >
              Fn
            </button>
            <button
              type="button"
              onClick={() => toggleModifier('ctrl')}
              className={`flex-[1.1] h-10 sm:h-12 rounded-lg border text-sm sm:text-base font-extrabold ${
                activeModifiers.ctrl
                  ? 'bg-sky-600 border-sky-300 text-white'
                  : 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700'
              }`}
            >
              Ctrl
            </button>
            <button
              type="button"
              onClick={() => triggerVirtualKey('Win')}
              className="flex-1 h-10 sm:h-12 rounded-lg border bg-slate-800 border-slate-600 text-sky-300 hover:bg-slate-700 text-xs sm:text-sm font-bold"
              title="Windows Key (Win / Win+R)"
            >
              Win
            </button>
            <button
              type="button"
              onClick={() => toggleModifier('alt')}
              className={`flex-1 h-12 sm:h-14 rounded-lg border text-sm sm:text-base font-extrabold ${
                activeModifiers.alt
                  ? 'bg-sky-600 border-sky-300 text-white'
                  : 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700'
              }`}
            >
              Alt
            </button>
            <button
              type="button"
              onClick={() => triggerVirtualKey(' ')}
              className="flex-[4.2] h-10 sm:h-12 rounded-lg border bg-slate-900 border-slate-600 text-white hover:bg-slate-800 text-xs sm:text-sm font-bold"
            >
              {keyboardLang === 'ar' ? 'مسافة (Space)' : 'Space'}
            </button>
            <button
              type="button"
              onClick={toggleKeyboardLang}
              className="flex-[1.2] h-10 sm:h-12 rounded-lg border bg-slate-800 border-slate-600 text-sky-200 hover:bg-slate-700 text-xs sm:text-sm font-bold"
            >
              AR/EN
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
