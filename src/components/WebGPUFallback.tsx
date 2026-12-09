import { AlertTriangle, Cpu, ExternalLink } from 'lucide-react';

interface WebGPUFallbackProps {
  message?: string;
}

export function WebGPUFallback({ message }: WebGPUFallbackProps) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#050814] p-6 text-slate-100">
      <div className="max-w-lg w-full rounded-2xl border border-cyan-500/30 bg-slate-950/90 p-8 shadow-2xl shadow-cyan-950/50 backdrop-blur-xl">
        <div className="flex items-center gap-3 text-amber-400 mb-4">
          <AlertTriangle className="h-7 w-7 shrink-0" />
          <h1 className="text-xl font-bold tracking-wide uppercase">
            WebGPU Required
          </h1>
        </div>

        <p className="text-slate-300 text-sm leading-relaxed mb-4">
          <strong className="text-cyan-300">Aethermon 3D: Digital Synchro</strong> runs on a
          pure <strong>WebGPU + TSL</strong> compute and rendering pipeline without WebGL fallback
          to power reactive meadows, cel-shaded visuals, and thousands of GPU physics blocks.
        </p>

        {message && (
          <div className="mb-5 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3.5 py-2.5 font-mono text-xs text-amber-200">
            {message}
          </div>
        )}

        <div className="space-y-2.5 text-xs text-slate-300 bg-slate-900/70 rounded-xl p-4 border border-slate-800">
          <div className="flex items-center gap-2 font-semibold text-cyan-300">
            <Cpu className="h-4 w-4" />
            <span>How to enable WebGPU:</span>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-slate-400">
            <li>Use the latest <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong>, or <strong>Safari 18+</strong>.</li>
            <li>Ensure hardware acceleration is enabled in browser settings.</li>
            <li>On Chrome/Edge, verify <code className="text-cyan-300">chrome://gpu</code> reports WebGPU Hardware Accelerated.</li>
          </ul>
        </div>

        <div className="mt-6 flex justify-end">
          <a
            href="https://caniuse.com/webgpu"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-500/20 border border-cyan-400/40 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/30 transition"
          >
            <span>Check Browser Support</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
