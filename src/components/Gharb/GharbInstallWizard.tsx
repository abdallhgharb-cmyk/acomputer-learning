import React, { useEffect, useState } from 'react';
import { Cpu, MemoryStick, PlayCircle, ShieldAlert } from 'lucide-react';
import { getGharbVmConfig, setGharbVmConfig, type GharbVmConfig } from '../../core/GharbVmBridge';

type Props = {
  nativeAvailable: boolean;
  engineReady: boolean;
  engineBundleAvailable: boolean;
  preparingEngine: boolean;
  onPrepareEngine: () => void;
  installActionAvailable: boolean;
  vmRunning: boolean;
  startingVm: boolean;
  onInstall: () => void;
  isoSelected: boolean;
  isoReadable: boolean;
  isoValidated: boolean;
  diskSelected: boolean;
  diskRandomAccess: boolean;
  diskSizeBytes: number;
  diskLocationLabel: string;
  engineFeedback: { kind: 'loading' | 'success' | 'error'; message: string } | null;
};

export const GharbInstallWizard: React.FC<Props> = ({
  nativeAvailable, engineReady, engineBundleAvailable, preparingEngine, onPrepareEngine, installActionAvailable, vmRunning, startingVm, onInstall, isoSelected, isoReadable, isoValidated, diskSelected, diskRandomAccess, diskSizeBytes, diskLocationLabel, engineFeedback,
}) => {
  const [config, setConfig] = useState<GharbVmConfig>({ ramMiB: 2048, cpuCores: 2, maxRamMiB: 2048, maxCpuCores: 2 });
  const [savedConfig, setSavedConfig] = useState({ ramMiB: 2048, cpuCores: 2 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [configReady, setConfigReady] = useState(false);

  useEffect(() => {
    if (!nativeAvailable) {
      setConfigReady(false);
      return;
    }
    let active = true;
    setConfigReady(false);
    void getGharbVmConfig().then(result => {
      if (!active) return;
      setConfig(result);
      setSavedConfig({ ramMiB: result.ramMiB, cpuCores: result.cpuCores });
      setError(null);
      setConfigReady(true);
    }).catch(() => {
      if (!active) return;
      setError('تعذّر قراءة إعدادات الآلة الافتراضية؛ لن يبدأ التثبيت بإعدادات افتراضية غير مؤكدة.');
      setConfigReady(false);
    });
    return () => { active = false; };
  }, [nativeAvailable]);

  const save = async (next: Pick<GharbVmConfig, 'ramMiB' | 'cpuCores'>): Promise<boolean> => {
    setBusy(true); setError(null); setSaved(false);
    try {
      const result = await setGharbVmConfig(next);
      setConfig(result);
      setSavedConfig({ ramMiB: result.ramMiB, cpuCores: result.cpuCores });
      setSaved(true);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حفظ الإعدادات.');
      return false;
    } finally { setBusy(false); }
  };

  const diskReady = diskSelected && diskRandomAccess && diskSizeBytes >= 32 * 1024 ** 3;
  const mediaReady = isoSelected && isoReadable && isoValidated && diskReady;
  const resourcesDirty = config.ramMiB !== savedConfig.ramMiB || config.cpuCores !== savedConfig.cpuCores;
  const canInstall = nativeAvailable && configReady && engineReady && mediaReady && installActionAvailable;

  const handleInstall = async () => {
    if (!canInstall || busy || startingVm || vmRunning) return;
    if (resourcesDirty) {
      const savedSuccessfully = await save({ ramMiB: config.ramMiB, cpuCores: config.cpuCores });
      if (!savedSuccessfully) return;
    }
    onInstall();
  };

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-5 sm:p-6 space-y-4">
      <div>
        <div className="text-xs font-bold tracking-wider text-indigo-700">WINDOWS INSTALLATION WIZARD</div>
        <h2 className="text-xl font-black text-slate-900 mt-1">إضافة وتثبيت Windows 10</h2>
        <p className="text-sm text-slate-600 mt-1 leading-6">إعداد الذاكرة والأنوية والوسائط قبل تسليمها لمحرك المحاكاة.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900"><MemoryStick className="w-5 h-5 text-indigo-600"/> الذاكرة الافتراضية</div>
          <div className="text-2xl font-black tabular-nums">{config.ramMiB} MB</div>
          <input aria-label="RAM MiB" type="range" min="512" max={Math.max(512, Math.min(3072, config.maxRamMiB))} step="256" value={Math.min(config.ramMiB, Math.max(512, Math.min(3072, config.maxRamMiB)))} disabled={!nativeAvailable || !configReady || busy} onChange={e => { setConfig(current => ({ ...current, ramMiB: Number(e.target.value) })); setSaved(false); }} className="w-full accent-indigo-600"/>
          <p className="text-xs text-slate-500">حد GHARB التحضيري: {Math.min(3072, config.maxRamMiB)} MB. نترك بقية الذاكرة لأندرويد.</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center gap-2 font-bold text-slate-900"><Cpu className="w-5 h-5 text-indigo-600"/> أنوية المعالج الافتراضي</div>
          <div className="text-2xl font-black tabular-nums">{config.cpuCores} نواة</div>
          <input aria-label="Virtual CPU cores" type="range" min="1" max={Math.max(1, Math.min(4, config.maxCpuCores))} step="1" value={Math.min(config.cpuCores, Math.max(1, Math.min(4, config.maxCpuCores)))} disabled={!nativeAvailable || !configReady || busy} onChange={e => { setConfig(current => ({ ...current, cpuCores: Number(e.target.value) })); setSaved(false); }} className="w-full accent-indigo-600"/>
          <p className="text-xs text-slate-500">عدد الأنوية المتاح للنظام المضيف: {config.maxCpuCores}.</p>
        </div>
      </div>

      <button type="button" onClick={() => void save({ ramMiB: config.ramMiB, cpuCores: config.cpuCores })} disabled={!nativeAvailable || !configReady || !resourcesDirty || busy} className="w-full rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-bold text-indigo-800 disabled:opacity-40">
        {busy ? 'جارٍ حفظ الموارد...' : 'حفظ إعدادات الذاكرة والأنوية'}
      </button>

      <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-sm">
        <div className="font-bold text-slate-900">فحص ملفات التثبيت</div>
        <div className={isoSelected && isoReadable ? 'text-emerald-700' : 'text-amber-700'}>{isoSelected && isoReadable && isoValidated ? '✓ ملف ISO يحتوي على كتالوج إقلاع BIOS صالح (El Torito)' : '• اختر Windows ISO واجتز فحص التوقيع أولاً'}</div>
        <div className={diskReady ? 'text-emerald-700' : 'text-amber-700'}>{diskReady ? `✓ القرص ${diskLocationLabel} بسعة 32GB أو أكبر وجاهز للوصول العشوائي` : '• أنشئ قرصًا داخليًا 32GB على الأقل أو اختر قرص USB صالحًا'}</div>
        <div className={engineReady ? 'text-emerald-700' : 'text-amber-700'}>{engineReady ? '✓ محرك المحاكاة متاح' : '• محرك x86-64/TCG لم يجتز اختبار الجاهزية بعد'}</div>
        <div className="text-xs text-slate-500">{engineBundleAvailable ? 'حزمة QEMU موجودة داخل APK؛ لم تُجرّب بعد.' : 'حزمة QEMU الأصلية لم تُضمّن في APK بعد.'}</div>
        <button type="button" onClick={onPrepareEngine} disabled={!nativeAvailable || !engineBundleAvailable || engineReady || preparingEngine} className="w-full rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-bold text-sky-800 disabled:opacity-40">
          {preparingEngine ? 'جارٍ استخراج واختبار QEMU...' : engineReady ? 'محرك QEMU اجتاز اختبار التشغيل' : 'تجهيز واختبار محرك QEMU'}
        </button>
        {engineFeedback && (
          <div
            role={engineFeedback.kind === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={engineFeedback.kind === 'error'
              ? 'rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-800'
              : engineFeedback.kind === 'success'
                ? 'rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm leading-6 text-emerald-800'
                : 'rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm leading-6 text-sky-800'}
          >
            {engineFeedback.message}
          </div>
        )}
      </div>

      <button type="button" onClick={() => void handleInstall()} disabled={!canInstall || busy || startingVm || vmRunning} title={!configReady ? 'جارٍ قراءة إعدادات الجهاز' : !engineReady ? 'محرك TCG لم يجتز اختبار الجاهزية' : !installActionAvailable ? 'وظيفة تشغيل التثبيت الأصلية لم تُدمج بعد' : resourcesDirty ? 'سيحفظ GHARB إعدادات الذاكرة والأنوية تلقائيًا قبل التشغيل' : undefined} className="w-full min-h-14 rounded-xl bg-indigo-700 text-white font-black flex items-center justify-center gap-2 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed">
        <PlayCircle className="w-5 h-5"/> {startingVm ? 'جارٍ تشغيل مثبت Windows...' : vmRunning ? 'مثبت Windows يعمل' : 'بدء تثبيت Windows 10'}
      </button>
      {resourcesDirty && <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900">تم تغيير الذاكرة أو الأنوية. عند الضغط على «بدء تثبيت Windows»، سيحفظ GHARB القيم الجديدة تلقائيًا أولاً، ثم يبدأ التشغيل. لن يغيّر ملف ISO أو القرص المحدد.</div>}
      <div className="flex items-start gap-2 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 leading-5">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5"/>
عند نجاح الفحوص، يبدأ هذا الزر محرك QEMU باستخدام ملف ISO والقرص الداخلي أو USB المحدد. سيظهر بعد ذلك عرض الشاشة الافتراضية. نجاح بدء المحرك لا يضمن اكتمال تثبيت Windows؛ يجب متابعة شاشة المثبّت.
      </div>
      {saved && <div className="text-xs text-emerald-700">تم حفظ إعدادات الذاكرة والأنوية على الجهاز.</div>}
      {error && <div role="alert" className="text-xs text-red-700">{error}</div>}
      {busy && <div className="text-xs text-slate-500">جارٍ حفظ الإعدادات...</div>}
    </section>
  );
};
