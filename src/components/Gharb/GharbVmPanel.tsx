import React, { useCallback, useEffect, useState } from 'react';
import { GharbInstallWizard } from './GharbInstallWizard';
import { GharbVncConsole } from './GharbVncConsole';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Usb,
} from 'lucide-react';
import {
  chooseGharbExternalDrive,
  chooseGharbExternalDiskImage,
  forgetGharbExternalDiskImage,
  getGharbEngineBundleStatus,
  prepareGharbEngine,
  getGharbWindowsVmStatus,
  getGharbWindowsVmLog,
  startGharbWindowsVm,
  testGharbWindowsIso,
  stopGharbWindowsVm,
  createGharbExternalDiskImage,
  getGharbExternalDiskStatus,
  deleteGharbExternalDiskImage,
  chooseGharbWindowsIso,
  getGharbWindowsIsoStatus,
  forgetGharbWindowsIso,
  createGharbDiskImage,
  deleteGharbDiskImage,
  getGharbExternalDriveStatus,
  getGharbHostInfo,
  isGharbVmNativeAvailable,
  forgetGharbExternalDrive,
  listGharbDiskImages,
  type GharbDiskImage,
  type GharbExternalDriveStatus,
  type GharbIsoStatus,
  type GharbHostInfo,
} from '../../core/GharbVmBridge';

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const amount = value / Math.pow(1024, exp);
  return `${amount.toFixed(exp >= 2 ? 1 : 0)} ${units[exp]}`;
}

function diskSizeLabel(bytes: number): string {
  return `${(bytes / (1024 ** 3)).toFixed(0)} GB`;
}

export const GharbVmPanel: React.FC = () => {
  const nativeAvailable = isGharbVmNativeAvailable();
  const [host, setHost] = useState<GharbHostInfo | null>(null);
  const [disks, setDisks] = useState<GharbDiskImage[]>([]);
  const [externalDrive, setExternalDrive] = useState<GharbExternalDriveStatus | null>(null);
  const [windowsIso, setWindowsIso] = useState<GharbIsoStatus | null>(null);
  const [engineBundleAvailable, setEngineBundleAvailable] = useState(false);
  const [vmStatus, setVmStatus] = useState<{ running: boolean; pid: number; installMode: boolean; vncWebSocketPort: number; logPath: string } | null>(null);
  const [vmLog, setVmLog] = useState<{ available: boolean; content: string; truncated: boolean; sizeBytes: number; modifiedAt: number } | null>(null);
  const [externalDisk, setExternalDisk] = useState<{ name: string; sizeBytes: number; uri: string; randomAccess: boolean; ownedByGharb: boolean } | null>(null);
  const [preferredDiskLocation, setPreferredDiskLocation] = useState<'internal' | 'external'>('internal');
  const [availableBytes, setAvailableBytes] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [engineFeedback, setEngineFeedback] = useState<{ kind: 'loading' | 'success' | 'error'; message: string } | null>(null);
  const [isoTestFeedback, setIsoTestFeedback] = useState<{ kind: 'loading' | 'success' | 'error'; message: string } | null>(null);
  const minimumVmDiskBytes = 32 * 1024 ** 3;
  const internalDisk = disks.find(disk => disk.sizeBytes >= minimumVmDiskBytes) ?? null;
  const usableExternalDisk = externalDisk?.randomAccess && externalDisk.sizeBytes >= minimumVmDiskBytes ? externalDisk : null;
  const vmDiskLocation = preferredDiskLocation === 'external' && usableExternalDisk
    ? 'external'
    : internalDisk
      ? 'internal'
      : usableExternalDisk
        ? 'external'
        : preferredDiskLocation;
  const activeVmDisk = vmDiskLocation === 'internal' ? internalDisk : usableExternalDisk;

  const refresh = useCallback(async () => {
    if (!nativeAvailable) {
      setLoading(false);
      setHost(null);
      setDisks([]);
      setVmStatus(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [hostInfo, diskState, externalState, isoState, externalDiskState, engineState, vmState] = await Promise.all([
        getGharbHostInfo(),
        listGharbDiskImages(),
        getGharbExternalDriveStatus(),
        getGharbWindowsIsoStatus(),
        getGharbExternalDiskStatus(),
        getGharbEngineBundleStatus(),
        getGharbWindowsVmStatus(),
      ]);
      setHost(hostInfo);
      setDisks(diskState.disks);
      setExternalDrive(externalState);
      setWindowsIso(isoState);
      setEngineBundleAvailable(engineState.bundleAvailable);
      setVmStatus(vmState);
      setExternalDisk(externalDiskState.selected ? { name: externalDiskState.name, sizeBytes: externalDiskState.sizeBytes, uri: externalDiskState.uri, randomAccess: externalDiskState.randomAccess, ownedByGharb: externalDiskState.ownedByGharb } : null);
      setAvailableBytes(diskState.availableBytes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر قراءة حالة GHARB.');
    } finally {
      setLoading(false);
    }
  }, [nativeAvailable]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleChooseExternalDrive = async () => {
    setBusy('external-drive');
    setNotice(null);
    setError(null);
    try {
      const result = await chooseGharbExternalDrive();
      if (result.selected) {
        setExternalDrive(result);
        setNotice(`تم حفظ صلاحية الوصول إلى ${result.displayName} لاستخدامها في مرحلة ربط القرص الافتراضي.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر اختيار وحدة USB.');
    } finally {
      setBusy(null);
    }
  };

  const handleForgetExternalDrive = async () => {
    setBusy('forget-external-drive');
    setNotice(null);
    setError(null);
    try {
      await forgetGharbExternalDrive();
      setExternalDrive({ selected: false, displayName: '', writable: false });
      setNotice('تم إلغاء صلاحية الوصول إلى وحدة التخزين الخارجية.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إلغاء وحدة التخزين.');
    } finally {
      setBusy(null);
    }
  };


  const handleChooseExistingExternalDisk = async () => {
    setBusy('existing-external-disk');
    setNotice(null);
    setError(null);
    try {
      const result = await chooseGharbExternalDiskImage();
      if (result.selected && result.disk) {
        const disk = {
          name: result.disk.name,
          sizeBytes: result.disk.sizeBytes,
          uri: result.disk.uri,
          randomAccess: result.disk.randomAccess,
          ownedByGharb: false,
        };
        setExternalDisk(disk);
        setPreferredDiskLocation('external');
        setNotice(`تم ربط ملف القرص الموجود ${disk.name} مباشرة دون نسخه أو تهيئته.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر ربط ملف القرص الموجود.');
    } finally {
      setBusy(null);
    }
  };

  const handleForgetExternalDisk = async () => {
    setBusy('forget-external-disk');
    setNotice(null);
    setError(null);
    try {
      await forgetGharbExternalDiskImage();
      setExternalDisk(null);
      setPreferredDiskLocation('internal');
      setNotice('تم إلغاء ربط القرص فقط؛ لم يتم حذف ملفه من USB أو SSD.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إلغاء ربط القرص.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateExternalDisk = async (sizeGiB: 32 | 64) => {
    if (!externalDrive?.selected || !externalDrive.writable) {
      setError('اختر USB أو SSD بصلاحية كتابة أولاً.');
      return;
    }
    setBusy(`external-disk-${sizeGiB}`);
    setNotice(null);
    setError(null);
    try {
      const result = await createGharbExternalDiskImage(sizeGiB);
      setExternalDisk({ name: result.disk.name, sizeBytes: result.disk.sizeBytes, uri: result.disk.uri, randomAccess: result.disk.randomAccess, ownedByGharb: true });
      setNotice(`تم إنشاء ملف القرص ${result.disk.name} على وحدة التخزين الخارجية.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إنشاء ملف القرص على USB.');
    } finally {
      setBusy(null);
    }
  };


  const handleDeleteExternalDisk = async () => {
    if (!externalDisk) return;
    if (!window.confirm(`حذف ملف القرص الخارجي ${externalDisk.name} نهائياً؟`)) return;
    setBusy('delete-external-disk');
    setError(null);
    setNotice(null);
    try {
      if (!externalDisk.ownedByGharb) {
        setError('هذا قرص موجود ربطته فقط؛ استخدم إلغاء الربط حتى يبقى الملف محفوظاً.');
        return;
      }
      await deleteGharbExternalDiskImage();
      setExternalDisk(null);
      setNotice('تم حذف ملف القرص الخارجي.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حذف القرص الخارجي.');
    } finally {
      setBusy(null);
    }
  };

  const handleStartWindowsVm = async (installMode = true) => {
    setBusy('start-vm');
    setError(null);
    setNotice(null);
    try {
      const result = await startGharbWindowsVm(installMode, vmDiskLocation === 'internal' ? internalDisk?.id : undefined);
      setVmStatus({
        running: result.running,
        pid: result.pid,
        installMode: result.installMode,
        vncWebSocketPort: result.vncWebSocketPort,
        logPath: result.logPath,
      });
      setNotice(installMode
        ? 'بدأ محرك QEMU وفتح منفذ شاشة VNC. تحقّق من ظهور شاشة مثبت Windows؛ نجاح التشغيل لا يؤكد اكتمال تثبيت النظام.'
        : `بدأ محرك QEMU بمحاولة الإقلاع من القرص ${vmDiskLocation === 'internal' ? 'الداخلي' : 'الخارجي'}؛ لم يتم تأكيد دخول Windows بعد.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر بدء تثبيت Windows.');
      try { setVmStatus(await getGharbWindowsVmStatus()); } catch {}
    } finally {
      setBusy(null);
    }
  };

  const handleStopWindowsVm = async () => {
    setBusy('stop-vm');
    setError(null);
    try {
      await stopGharbWindowsVm();
      setVmStatus({ running: false, pid: -1, installMode: true, vncWebSocketPort: 5700, logPath: '' });
      setNotice('تم إيقاف الكمبيوتر الافتراضي.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إيقاف الكمبيوتر الافتراضي.');
    } finally {
      setBusy(null);
    }
  };

  const handleReadVmLog = async () => {
    setBusy('vm-log');
    setError(null);
    setNotice(null);
    try {
      const result = await getGharbWindowsVmLog();
      setVmLog(result);
      setNotice(result.available
        ? `تم جلب سجل QEMU (${formatBytes(result.sizeBytes)}).`
        : 'لا يوجد سجل محفوظ بعد؛ نفّذ محاولة تشغيل واحدة ثم أعد القراءة.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّرت قراءة سجل QEMU.');
    } finally {
      setBusy(null);
    }
  };

  const handleCopyVmLog = async () => {
    if (!vmLog) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(vmLog.content);
        setNotice('تم نسخ سجل QEMU. أرسله في المحادثة حتى نحدد سبب التوقف.');
      } else {
        window.prompt('انسخ سجل QEMU من المربع التالي:', vmLog.content);
      }
    } catch {
      window.prompt('انسخ سجل QEMU من المربع التالي:', vmLog.content);
    }
  };

  useEffect(() => {
    if (!vmStatus?.running || busy !== null) return;
    const timer = window.setInterval(() => {
      void getGharbWindowsVmStatus().then(setVmStatus).catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [vmStatus?.running, busy]);

  const handlePrepareEngine = async () => {
    if (!engineBundleAvailable) {
      const message = 'حزمة QEMU غير موجودة داخل نسخة APK الحالية.';
      setError(message);
      setEngineFeedback({ kind: 'error', message });
      return;
    }
    setBusy('prepare-engine');
    setNotice(null);
    setError(null);
    setEngineFeedback({
      kind: 'loading',
      message: 'بدأ الفحص: استخراج ملفات QEMU، ثم اختبار x86-64/TCG وBIOS وVNC وملفات القرص وISO.',
    });
    try {
      const result = await prepareGharbEngine();
      const message = result.message || `تم اختبار ${result.version} بنجاح.`;
      setNotice(message);
      setEngineFeedback({
        kind: 'success',
        message: `نجح فحص المحرك: ${result.version}. هذا يؤكد اجتياز اختبارات QEMU الأساسية، وليس اكتمال تثبيت Windows.`,
      });
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'تعذّر تجهيز محرك QEMU.';
      setError(message);
      setEngineFeedback({ kind: 'error', message });
    } finally {
      setBusy(null);
    }
  };

  const handleChooseWindowsIso = async () => {
    setIsoTestFeedback(null);
    setBusy('windows-iso');
    setNotice(null);
    setError(null);
    try {
      const result = await chooseGharbWindowsIso();
      if (result.selected) {
        setWindowsIso(result);
        setNotice(`تم حفظ صلاحية قراءة ملف ISO: ${result.name}. لم يتم إقلاعه بعد.`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'اختر ملف Windows ISO صالحاً.');
    } finally {
      setBusy(null);
    }
  };

  const handleTestWindowsIso = async () => {
    if (!windowsIso?.selected || !windowsIso.readable || !windowsIso.validated) {
      setIsoTestFeedback({ kind: 'error', message: 'اختر ملف ISO واجتز فحصه البنيوي أولاً.' });
      return;
    }
    if (host?.engineReady !== true) {
      setIsoTestFeedback({ kind: 'error', message: 'جهّز محرك QEMU واجتز اختبار الجاهزية أولاً.' });
      return;
    }
    if (vmStatus?.running) {
      setIsoTestFeedback({ kind: 'error', message: 'أوقف جلسة QEMU الحالية قبل اختبار ISO.' });
      return;
    }

    setBusy('test-iso');
    setNotice(null);
    setError(null);
    setIsoTestFeedback({
      kind: 'loading',
      message: 'يجري الاختبار عبر BIOS: قراءة قطاع 17 وكتالوج El Torito وصورة الإقلاع. لن يبدأ Windows ولن يُفتح أي قرص افتراضي.',
    });
    try {
      const result = await testGharbWindowsIso();
      setIsoTestFeedback({ kind: 'success', message: result.message });
      setNotice('اجتاز ملف Windows ISO اختبار القراءة بواسطة BIOS دون تشغيل Windows أو توصيل قرص افتراضي.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'فشل اختبار قراءة Windows ISO بواسطة BIOS.';
      setIsoTestFeedback({ kind: 'error', message });
    } finally {
      setBusy(null);
    }
  };

  const handleForgetWindowsIso = async () => {
    setIsoTestFeedback(null);
    setBusy('forget-iso');
    try {
      await forgetGharbWindowsIso();
      setWindowsIso({ selected: false, name: '', sizeBytes: -1, readable: false, validated: false });
      setNotice('تم إلغاء اختيار ملف ISO.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر إلغاء ملف ISO.');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateDisk = async (sizeGiB: 32 | 64) => {
    setBusy(`create-${sizeGiB}`);
    setNotice(null);
    setError(null);
    try {
      const diskName = `windows-${sizeGiB}g-${Date.now()}`;
      await createGharbDiskImage(diskName, sizeGiB);
      setNotice(`تم إنشاء حاوية قرص GHARB بسعة ${sizeGiB} جيجابايت.`);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message === 'GHARB_ANDROID_PLUGIN_UNAVAILABLE'
          ? 'إضافة GHARB الأصلية غير متاحة في هذه النسخة.'
          : cause instanceof Error
            ? cause.message
            : 'تعذّر إنشاء القرص الافتراضي.',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteDisk = async (disk: GharbDiskImage) => {
    const confirmed = window.confirm(
      `حذف حاوية القرص ${disk.name}؟ لا يمكن التراجع عن حذف هذا الملف.`,
    );
    if (!confirmed) return;

    setBusy(disk.id);
    setNotice(null);
    setError(null);
    try {
      await deleteGharbDiskImage(disk.id);
      setNotice(`تم حذف ${disk.name}.`);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذّر حذف القرص.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      <section className="rounded-3xl bg-slate-950 text-white p-6 sm:p-8 overflow-hidden relative">
        <div className="absolute -top-16 -end-10 w-56 h-56 rounded-full bg-sky-500/10 blur-3xl pointer-events-none" />
        <div className="relative flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
          <div className="space-y-2">
            <div className="text-xs font-bold tracking-[0.2em] text-sky-300">GHARB VIRTUAL PC</div>
            <h1 className="text-2xl sm:text-3xl font-black">نواة الحاسوب الافتراضي GHARB</h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-7">
              نواة حاسوب افتراضي تعمل بمحرك QEMU/TCG على Android ARM64، مع قرص داخلي افتراضي افتراضيًا، وملف ISO وعرض VNC.
            </p>
          </div>
          <div className="w-16 h-16 rounded-2xl border border-sky-400/30 bg-sky-400/10 flex items-center justify-center shrink-0">
            <Cpu className="w-9 h-9 text-sky-300" />
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-5 flex gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h2 className="font-bold text-amber-950">تنبيه تقني مهم</h2>
          <p className="text-sm text-amber-900 leading-6">
            تم بناء مسار تشغيل QEMU/TCG وربط أوامر بدء وإيقاف الآلة الافتراضية وواجهة VNC. لا نعتمد الجاهزية حتى يُبنى المحرك داخل APK ويجتاز اختبار تشغيل فعلي على الجهاز. تثبيت Windows نفسه لم يُتحقق منه بعد.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500"><ShieldCheck className="w-4 h-4" /> حالة الإضافة</div>
          <div className="mt-2 font-bold text-slate-900">{nativeAvailable ? 'متصلة بأندرويد' : 'تحتاج APK محدثاً'}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500"><Cpu className="w-4 h-4" /> معمارية المعالج</div>
          <div className="mt-2 font-bold text-slate-900" dir="ltr">{host?.primaryAbi || (nativeAvailable ? 'جارٍ الفحص...' : 'غير متاحة في المتصفح')}</div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-slate-500"><Database className="w-4 h-4" /> المساحة الحرة</div>
          <div className="mt-2 font-bold text-slate-900">{nativeAvailable ? formatBytes(availableBytes || host?.availableBytes || 0) : '—'}</div>
        </div>
      </div>

      {!nativeAvailable && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700 leading-7">
          افتح نسخة Android APK التي تحتوي على إضافة GHARB الأصلية لقراءة مواصفات الهاتف وإنشاء الأقراص. في المتصفح يمكن استعراض هذه الشاشة فقط.
        </div>
      )}

      {host && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-bold text-slate-900">معلومات الجهاز المضيف</h2>
            <button type="button" onClick={() => void refresh()} disabled={loading} className="p-2 rounded-lg border border-slate-200 text-slate-600 disabled:opacity-50" aria-label="تحديث">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="bg-slate-50 rounded-xl p-3"><div className="text-xs text-slate-500">الجهاز</div><div className="font-semibold mt-1">{host.manufacturer} {host.model}</div></div>
            <div className="bg-slate-50 rounded-xl p-3"><div className="text-xs text-slate-500">إصدار Android API</div><div className="font-semibold mt-1">{host.androidApi}</div></div>
            <div className="bg-slate-50 rounded-xl p-3 col-span-2"><div className="text-xs text-slate-500">المعماريات المدعومة</div><div className="font-semibold mt-1 break-all" dir="ltr">{host.supportedAbis.join(', ') || 'Unknown'}</div></div>
            <div className="bg-slate-50 rounded-xl p-3 col-span-2"><div className="text-xs text-slate-500">واجهة KVM في Android</div><div className="font-semibold mt-1">{host.kvmDevicePresent ? (host.kvmReadable && host.kvmWritable ? 'الجهاز ظاهر ويمكن الوصول إليه' : 'الجهاز موجود لكن الوصول مقيد') : 'غير ظاهرة للتطبيق'}</div><p className="text-xs text-slate-500 mt-1 leading-5">حتى عند توفر KVM، لا يسرّع ذلك ضيف x86-64 على معالج ARM؛ يفيد أساساً مع ضيف ARM64.</p></div>
          </div>
        </section>
      )}


      <section className="rounded-2xl border border-sky-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-sky-50 flex items-center justify-center"><Usb className="w-6 h-6 text-sky-700" /></div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">تخزين Windows على USB / SSD</h2>
            <p className="text-sm text-slate-500 mt-1">اختر مجلد وحدة التخزين الخارجية واحفظ صلاحية الوصول إليه، ثم أنشئ ملف القرص عليها.</p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          {externalDrive?.selected ? (
            <div className="space-y-1">
              <div className="font-bold text-slate-900">{externalDrive.displayName || 'وحدة تخزين خارجية'}</div>
              <div className={externalDrive.writable ? 'text-emerald-700' : 'text-amber-700'}>{externalDrive.writable ? 'تم حفظ صلاحية القراءة والكتابة' : 'الوحدة محددة لكن صلاحية الكتابة غير متاحة'}</div>
            </div>
          ) : (
            <div className="text-slate-600">لم يتم اختيار USB أو SSD بعد. صِل الوحدة عبر OTG ثم اختر مجلدها.</div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!nativeAvailable || busy !== null} onClick={() => void handleChooseExternalDrive()} className="px-4 py-3 rounded-xl bg-sky-700 text-white font-bold text-sm flex items-center gap-2 disabled:opacity-40">
            <Usb className="w-4 h-4" /> {busy === 'external-drive' ? 'جارٍ فتح منتقي الملفات...' : 'اختيار USB / SSD'}
          </button>
          {externalDrive?.selected && (
            <button type="button" disabled={busy !== null} onClick={() => void handleForgetExternalDrive()} className="px-4 py-3 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm disabled:opacity-40">إلغاء الاختيار</button>
          )}
        </div>
        {usableExternalDisk && <button type="button" onClick={() => setPreferredDiskLocation('external')} className={`w-full rounded-xl px-4 py-3 text-sm font-bold ${vmDiskLocation === 'external' ? 'bg-emerald-100 text-emerald-800' : 'border border-slate-300 text-slate-700'}`}>{vmDiskLocation === 'external' ? 'USB / SSD هو القرص المحدد حاليًا' : 'استخدام قرص USB / SSD بدل القرص الداخلي'}</button>}
        <p className="text-xs text-slate-500 leading-5">USB / SSD خيار إضافي. عند وجود قرص داخلي صالح يستخدمه GHARB افتراضيًا، ويمكن اختيار القرص الخارجي من هنا.</p>
      </section>


      <section className="rounded-2xl border border-sky-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-sky-50 flex items-center justify-center"><HardDrive className="w-6 h-6 text-sky-700" /></div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">إنشاء قرص Windows على USB</h2>
            <p className="text-sm text-slate-500 mt-1">ينشئ ملف قرص RAW بحجم 32 أو 64GB على وحدة USB/SSD المحددة، لا على ذاكرة الهاتف.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!nativeAvailable || busy !== null} onClick={() => void handleChooseExistingExternalDisk()}
            className="px-4 py-3 rounded-xl border border-sky-300 bg-sky-50 text-sky-900 font-bold text-sm disabled:opacity-40">
            {busy === 'existing-external-disk' ? 'جارٍ اختيار القرص الموجود...' : 'ربط ملف قرص موجود (.img)'}
          </button>
          {externalDisk && (
            <button type="button" disabled={busy !== null} onClick={() => void handleForgetExternalDisk()}
              className="px-4 py-3 rounded-xl border border-slate-300 text-slate-700 text-sm disabled:opacity-40">
              إلغاء الربط دون حذف الملف
            </button>
          )}
        </div>
        <p className="text-xs text-slate-600 leading-5">إذا كان لديك ملف GHARB-Windows-32GB.img سابقاً، اربط الملف نفسه من USB/SSD. لا تنشئ قرصاً جديداً؛ الربط لا ينسخ الملف ولا يهيئه.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[32, 64].map((size) => (
            <button key={size} type="button" disabled={!nativeAvailable || !externalDrive?.selected || !externalDrive.writable || busy !== null}
              onClick={() => void handleCreateExternalDisk(size as 32 | 64)}
              className="min-h-14 rounded-xl bg-sky-700 hover:bg-sky-600 text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed">
              <Plus className="w-4 h-4" />
              {busy === `external-disk-${size}` ? 'جارٍ الإنشاء...' : `إنشاء قرص USB ${size} GB`}
            </button>
          ))}
        </div>
        {externalDisk && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex items-center gap-2"><div className="flex-1 min-w-0">القرص الخارجي: <b dir="ltr" className="break-all">{externalDisk.name}</b> · {diskSizeLabel(externalDisk.sizeBytes)} · {externalDisk.randomAccess ? 'قراءة/كتابة عشوائية متاحة' : 'وحدة التخزين لا تدعم الوصول العشوائي'} · {externalDisk.ownedByGharb ? 'أنشأه GHARB' : 'ملف موجود تم ربطه دون نسخه'}</div>{externalDisk.ownedByGharb && <button type="button" onClick={() => void handleDeleteExternalDisk()} disabled={busy !== null} className="p-2 text-red-700 disabled:opacity-40" aria-label="حذف القرص الخارجي"><Trash2 className="w-4 h-4" /></button>}</div>}
        <p className="text-xs text-amber-800 bg-amber-50 rounded-lg p-3 leading-5">استخدم وحدة exFAT أو نظام ملفات يدعم الملفات الأكبر من 4GB، واترك مساحة فارغة كافية. سيُستخدم ملف RAW مباشرة كقرص للآلة الافتراضية؛ لا تفصل USB أثناء تشغيل Windows.</p>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-50 flex items-center justify-center"><Database className="w-6 h-6 text-indigo-700" /></div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">اختيار ملف Windows 10 ISO</h2>
            <p className="text-sm text-slate-500 mt-1">حدد ملف ISO صالحاً من الهاتف أو USB؛ يتحقق GHARB من توقيع ISO ويحفظ إذن القراءة.</p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          {windowsIso?.selected ? <div className="space-y-1">
            <div className="font-bold text-slate-900 break-all" dir="ltr">{windowsIso.name}</div>
            <div className="text-emerald-700">{windowsIso.readable && windowsIso.validated ? 'تم التحقق من توقيع ISO وصلاحية القراءة' : 'ISO لم يجتز الفحص البنيوي'}</div>
            {windowsIso.sizeBytes > 0 && <div className="text-xs text-slate-500">{formatBytes(windowsIso.sizeBytes)}</div>}
          </div> : <div className="text-slate-600">لم يتم اختيار ملف ISO.</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!nativeAvailable || busy !== null} onClick={() => void handleChooseWindowsIso()} className="px-4 py-3 rounded-xl bg-indigo-700 text-white font-bold text-sm disabled:opacity-40">
            {busy === 'windows-iso' ? 'جارٍ اختيار ISO...' : 'اختيار Windows ISO'}
          </button>
          {windowsIso?.selected && <button type="button" disabled={busy !== null} onClick={() => void handleForgetWindowsIso()} className="px-4 py-3 rounded-xl border border-slate-300 text-slate-700 text-sm disabled:opacity-40">إلغاء ISO</button>}
        </div>
        {windowsIso?.selected && (
          <div className="space-y-2">
            <button
              type="button"
              disabled={!nativeAvailable || host?.engineReady !== true || vmStatus?.running === true || busy !== null || !windowsIso.readable || !windowsIso.validated}
              onClick={() => void handleTestWindowsIso()}
              className="w-full rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm font-bold text-sky-900 disabled:opacity-40"
            >
              {busy === 'test-iso' ? 'جارٍ تجهيز نسخة ISO محلية ثم فحص BIOS...' : 'تجهيز وفحص ISO محلياً بواسطة BIOS (دون تشغيل Windows)'}
            </button>
            <p className="text-xs text-slate-600 leading-5">هذا الفحص ينسخ ملف ISO الذي اخترته مسبقاً إلى ملف محلي عادي داخل مساحة GHARB (لا ينزّله من الإنترنت)، ثم يختبر قطاعات الإقلاع عبر QEMU وBIOS. يحتاج مساحة حرة إضافية بحجم ISO مع احتياطي 512MB. لا يحتاج إلى اختيار قرص Windows، ولا يكتب على أي قرص، ولا يبدأ التثبيت. تُحذف النسخة المحلية المؤقتة بعد إيقاف الجهاز الافتراضي.</p>
            {isoTestFeedback && (
              <div role={isoTestFeedback.kind === 'error' ? 'alert' : 'status'} aria-live="polite" className={isoTestFeedback.kind === 'error'
                ? 'rounded-xl border border-red-200 bg-red-50 p-3 text-sm leading-6 text-red-800'
                : isoTestFeedback.kind === 'success'
                  ? 'rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm leading-6 text-emerald-800'
                  : 'rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm leading-6 text-sky-800'}>
                {isoTestFeedback.message}
              </div>
            )}
          </div>
        )}
        <p className="text-xs text-slate-500 leading-5">يُعاد فحص ملف ISO عند فتح GHARB وعند بدء التثبيت. لا تفصل مكان حفظ ISO أثناء التشغيل.</p>
      </section>

      <GharbInstallWizard
        nativeAvailable={nativeAvailable}
        engineReady={host?.engineReady === true}
        installActionAvailable={true}
        vmRunning={vmStatus?.running === true}
        startingVm={busy === 'start-vm'}
        onInstall={() => void handleStartWindowsVm()}
        engineBundleAvailable={engineBundleAvailable}
        preparingEngine={busy === 'prepare-engine'}
        engineFeedback={engineFeedback}
        onPrepareEngine={() => void handlePrepareEngine()}
        isoSelected={windowsIso?.selected === true}
        isoReadable={windowsIso?.readable === true}
        isoValidated={windowsIso?.validated === true}
        diskSelected={activeVmDisk !== null}
        diskRandomAccess={vmDiskLocation === 'internal' ? internalDisk !== null : usableExternalDisk?.randomAccess === true}
        diskSizeBytes={activeVmDisk?.sizeBytes ?? 0}
        diskLocationLabel={vmDiskLocation === 'internal' ? 'الداخلي في ذاكرة الهاتف' : 'USB / SSD الخارجي'}
      />

      {nativeAvailable && (
        <section className="rounded-2xl border border-amber-200 bg-white p-5 space-y-3">
          <div>
            <h2 className="font-bold text-slate-900">سجل تشخيص QEMU</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">عند ظهور شاشة سوداء أو انقطاع الاتصال، اقرأ السجل من هنا. لا تحتاج إلى فتح مجلدات Android المخفية.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handleReadVmLog()} disabled={busy !== null} className="rounded-xl bg-amber-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">
              {busy === 'vm-log' ? 'جارٍ قراءة السجل...' : 'عرض سجل QEMU'}
            </button>
            {vmLog && (
              <button type="button" onClick={() => void handleCopyVmLog()} className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-bold text-slate-700">
                نسخ السجل
              </button>
            )}
          </div>
          {vmLog && (
            <div className="space-y-2">
              <div className="text-xs text-slate-500">
                {vmLog.available ? `حجم الملف: ${formatBytes(vmLog.sizeBytes)}${vmLog.truncated ? ' · المعروض آخر 48KB فقط' : ''}` : 'لا يوجد ملف سجل حتى الآن.'}
              </div>
              <pre dir="ltr" className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 text-xs leading-5 text-slate-100">{vmLog.content}</pre>
              <p className="text-xs text-slate-500">اضغط «نسخ السجل» ثم أرسله هنا؛ سأفحص رسالة الخطأ نفسها.</p>
            </div>
          )}
        </section>
      )}

      {vmStatus?.running && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-bold text-emerald-700">عملية QEMU تعمل · PID {vmStatus.pid}</div>
            <button type="button" onClick={() => void handleStopWindowsVm()} disabled={busy !== null} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              {busy === 'stop-vm' ? 'جارٍ الإيقاف...' : 'إيقاف Windows VM'}
            </button>
          </div>
          <GharbVncConsole running={vmStatus.running} port={vmStatus.vncWebSocketPort} />
          <div className="text-xs text-slate-500 break-all" dir="ltr">Log: {vmStatus.logPath}</div>
        </section>
      )}

      {host?.engineReady && activeVmDisk && !vmStatus?.running && (
        <button type="button" onClick={() => void handleStartWindowsVm(false)} disabled={busy !== null} className="w-full rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-4 text-sm font-bold text-emerald-800 disabled:opacity-40">
          {busy === 'start-vm' ? 'جارٍ تشغيل Windows...' : `تشغيل Windows المثبّت من القرص ${vmDiskLocation === 'internal' ? 'الداخلي' : 'الخارجي'}`}
        </button>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2"><HardDrive className="w-5 h-5 text-sky-600" /> إدارة الأقراص الافتراضية</h2>
            <p className="text-sm text-slate-500 mt-1">ملفات RAW خاصة بالتطبيق، محفوظة في مساحة التطبيق الداخلية.</p>
          </div>
          <button type="button" onClick={() => void refresh()} disabled={!nativeAvailable || loading || busy !== null} className="px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 flex items-center gap-2 disabled:opacity-40">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> تحديث القائمة
          </button>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 leading-6 space-y-2">
          <div>{internalDisk ? <>القرص الداخلي الافتراضي: <b dir="ltr">{internalDisk.name}</b> · {diskSizeLabel(internalDisk.sizeBytes)}.</> : 'لا يوجد قرص داخلي بسعة 32GB أو أكثر حتى الآن.'}</div>
          <div>{vmDiskLocation === 'internal' && internalDisk ? 'هذا القرص هو المحدد لتثبيت Windows وتشغيله.' : 'سيُستخدم قرص USB / SSD المحدد عند بدء المحاكاة.'}</div>
          {internalDisk && <button type="button" onClick={() => setPreferredDiskLocation('internal')} className={`w-full rounded-xl px-4 py-2 text-sm font-bold ${vmDiskLocation === 'internal' ? 'bg-emerald-200 text-emerald-900' : 'border border-emerald-300 text-emerald-800'}`}>{vmDiskLocation === 'internal' ? 'القرص الداخلي هو المحدد' : 'استخدام القرص الداخلي'}</button>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[32, 64].map((size) => (
            <button key={size} type="button" disabled={!nativeAvailable || availableBytes < size * 1024 ** 3 + 2 * 1024 ** 3 || busy !== null || vmStatus?.running === true} onClick={() => void handleCreateDisk(size as 32 | 64)} className="min-h-12 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">
              {busy === `create-${size}` ? 'جارٍ إنشاء القرص الداخلي...' : `إنشاء قرص داخلي ${size} GB`}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">المساحة الحرة داخل مساحة التطبيق: {formatBytes(availableBytes)}. يحتاج إنشاء القرص إلى المساحة المطلوبة مع احتياطي 2GB.</p>

        {notice && <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-800 flex items-start gap-2"><CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />{notice}</div>}
        {error && <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800">{error}</div>}

        <div className="space-y-2">
          {loading ? (
            <div className="text-sm text-slate-500 p-4 text-center">جارٍ فحص أقراص GHARB...</div>
          ) : disks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-sm text-slate-500">لا توجد أقراص GHARB حتى الآن.</div>
          ) : disks.map((disk) => (
            <div key={disk.id} className="rounded-xl border border-slate-200 p-3 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-sky-50 flex items-center justify-center shrink-0"><HardDrive className="w-5 h-5 text-sky-700" /></div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900 truncate">{disk.name}</div>
                <div className="text-xs text-slate-500 mt-1">{diskSizeLabel(disk.sizeBytes)} · RAW · {new Date(disk.modifiedAt).toLocaleDateString()}</div>
              </div>
              <button type="button" onClick={() => void handleDeleteDisk(disk)} disabled={busy !== null} className="p-2 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-40" aria-label={`حذف ${disk.name}`}>
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-slate-900 text-white p-5">
        <div className="font-bold">مراحل الإكمال والاختبار</div>
        <ol className="list-decimal list-inside text-sm text-slate-300 leading-7 mt-2 space-y-1">
          <li>اكتمال بناء QEMU ARM64 وإدراج runtime ومكتباته وBIOS داخل APK.</li>
          <li>نجاح اختبار تشغيل x86 PC باستخدام TCG وفتح منفذ VNC المحلي.</li>
          <li>اختبار حقيقي على Redmi 14C: إقلاع ISO والتعرّف على القرص الداخلي أو USB المحدد.</li>
          <li>إكمال تثبيت Windows، إعادة التشغيل، ثم الإقلاع من القرص بعد فصل ISO.</li>
          <li>اختبار الثبات والحرارة والذاكرة وحفظ حالة النظام.</li>
        </ol>
      </section>
    </div>
  );
};
