import { BODY_FLOATS } from 'three-avbd/advanced';
import type { ElementType } from '../../types/arena';
import type { ForceFieldDescriptor, ForceFieldType } from '../../types/physics';
import { FALLBACK_STEP_WGSL, FORCE_WGSL, REWIND_WGSL } from './physicsWgsl';

const MODE_ID: Record<ForceFieldType, number> = {
  RadialImpulse: 0,
  DirectionalBeam: 1,
  TunnelCleave: 2,
  TornadoLift: 3,
  VortexPull: 4,
};

const ELEMENT_RGB: Record<ElementType, [number, number, number]> = {
  Fire: [1.0, 0.42, 0.1],
  Thunder: [0.22, 0.78, 1.0],
  Dark: [0.78, 0.45, 1.0],
};

export class GpuForceKernel {
  private readonly device: GPUDevice;
  private readonly bodyBuffer: GPUBuffer;
  private readonly stressBuffer: GPUBuffer;
  private readonly homeBuffer: GPUBuffer;
  private readonly startBuffer: GPUBuffer;
  private readonly forceUniformBuf: GPUBuffer;
  private readonly rewindUniformBuf: GPUBuffer;
  private readonly fallbackUniformBuf: GPUBuffer;

  private readonly forcePipeline: GPUComputePipeline;
  private readonly forceBindGroup: GPUBindGroup;
  private readonly rewindPipeline: GPUComputePipeline;
  private readonly rewindBindGroup: GPUBindGroup;
  private readonly fallbackPipeline: GPUComputePipeline;
  private readonly fallbackBindGroup: GPUBindGroup;

  private readonly byteSize: number;
  private readonly forceData = new Float32Array(16);
  private readonly rewindData = new Float32Array(4);
  private readonly fallbackData = new Float32Array(4);

  constructor(
    device: GPUDevice,
    bodyBuffer: GPUBuffer,
    stressBuffer: GPUBuffer,
    maxBodies: number,
  ) {
    this.device = device;
    this.bodyBuffer = bodyBuffer;
    this.stressBuffer = stressBuffer;
    this.byteSize = maxBodies * BODY_FLOATS * 4;

    const storageUsage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    this.homeBuffer = device.createBuffer({
      label: 'aethermon-home-bodies',
      size: this.byteSize,
      usage: storageUsage,
    });
    this.startBuffer = device.createBuffer({
      label: 'aethermon-rewind-start',
      size: this.byteSize,
      usage: storageUsage,
    });

    this.forceUniformBuf = device.createBuffer({
      label: 'aethermon-force-uniforms',
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.rewindUniformBuf = device.createBuffer({
      label: 'aethermon-rewind-uniforms',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.fallbackUniformBuf = device.createBuffer({
      label: 'aethermon-fallback-uniforms',
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.forcePipeline = device.createComputePipeline({
      label: 'aethermon-force-field',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'force-wgsl', code: FORCE_WGSL }),
        entryPoint: 'main',
      },
    });
    this.forceBindGroup = device.createBindGroup({
      layout: this.forcePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.bodyBuffer } },
        { binding: 1, resource: { buffer: this.stressBuffer } },
        { binding: 2, resource: { buffer: this.forceUniformBuf } },
      ],
    });

    this.rewindPipeline = device.createComputePipeline({
      label: 'aethermon-chrono-rewind',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'rewind-wgsl', code: REWIND_WGSL }),
        entryPoint: 'main',
      },
    });
    this.rewindBindGroup = device.createBindGroup({
      layout: this.rewindPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.bodyBuffer } },
        { binding: 1, resource: { buffer: this.startBuffer } },
        { binding: 2, resource: { buffer: this.homeBuffer } },
        { binding: 3, resource: { buffer: this.stressBuffer } },
        { binding: 4, resource: { buffer: this.rewindUniformBuf } },
      ],
    });

    this.fallbackPipeline = device.createComputePipeline({
      label: 'aethermon-wgsl-fallback',
      layout: 'auto',
      compute: {
        module: device.createShaderModule({ label: 'fallback-wgsl', code: FALLBACK_STEP_WGSL }),
        entryPoint: 'main',
      },
    });
    this.fallbackBindGroup = device.createBindGroup({
      layout: this.fallbackPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.bodyBuffer } },
        { binding: 1, resource: { buffer: this.stressBuffer } },
        { binding: 2, resource: { buffer: this.fallbackUniformBuf } },
      ],
    });
  }

  public captureHomeState(): void {
    const encoder = this.device.createCommandEncoder({ label: 'capture-home' });
    encoder.copyBufferToBuffer(this.bodyBuffer, 0, this.homeBuffer, 0, this.byteSize);
    this.device.queue.submit([encoder.finish()]);
  }

  public beginRewind(): void {
    const encoder = this.device.createCommandEncoder({ label: 'begin-rewind' });
    encoder.copyBufferToBuffer(this.bodyBuffer, 0, this.startBuffer, 0, this.byteSize);
    this.device.queue.submit([encoder.finish()]);
  }

  public applyForceField(desc: ForceFieldDescriptor, bodyCount: number, dt = 1 / 60): void {
    const [dx, dy, dz] = desc.direction ?? [0, 0, -1];
    const [cr, cg, cb] = ELEMENT_RGB[desc.element];

    this.forceData.set([
      desc.origin[0],
      desc.origin[1],
      desc.origin[2],
      desc.radius,
      dx,
      dy,
      dz,
      desc.strength,
      MODE_ID[desc.type],
      desc.lift ?? 35,
      desc.spin ?? 28,
      dt,
      cr,
      cg,
      cb,
      bodyCount,
    ]);
    this.device.queue.writeBuffer(this.forceUniformBuf, 0, this.forceData);

    const encoder = this.device.createCommandEncoder({ label: 'force-dispatch' });
    const pass = encoder.beginComputePass({ label: 'force-pass' });
    pass.setPipeline(this.forcePipeline);
    pass.setBindGroup(0, this.forceBindGroup);
    pass.dispatchWorkgroups(Math.ceil(bodyCount / 64));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  public stepRewind(t: number, bodyCount: number): void {
    this.rewindData.set([t, bodyCount, 0, 0]);
    this.device.queue.writeBuffer(this.rewindUniformBuf, 0, this.rewindData);

    const encoder = this.device.createCommandEncoder({ label: 'rewind-dispatch' });
    const pass = encoder.beginComputePass({ label: 'rewind-pass' });
    pass.setPipeline(this.rewindPipeline);
    pass.setBindGroup(0, this.rewindBindGroup);
    pass.dispatchWorkgroups(Math.ceil(bodyCount / 64));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  public stepFallback(dt: number, gravity: number, bodyCount: number): void {
    this.fallbackData.set([dt, gravity, bodyCount, 0]);
    this.device.queue.writeBuffer(this.fallbackUniformBuf, 0, this.fallbackData);

    const encoder = this.device.createCommandEncoder({ label: 'fallback-dispatch' });
    const pass = encoder.beginComputePass({ label: 'fallback-pass' });
    pass.setPipeline(this.fallbackPipeline);
    pass.setBindGroup(0, this.fallbackBindGroup);
    pass.dispatchWorkgroups(Math.ceil(bodyCount / 64));
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  public clearStress(maxBodies: number): void {
    this.device.queue.writeBuffer(this.stressBuffer, 0, new Float32Array(maxBodies * 4));
  }

  public destroy(): void {
    this.homeBuffer.destroy();
    this.startBuffer.destroy();
    this.forceUniformBuf.destroy();
    this.rewindUniformBuf.destroy();
    this.fallbackUniformBuf.destroy();
  }
}
