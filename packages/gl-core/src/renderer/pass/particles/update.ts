import type { Renderer, Texture } from '@sakitam-gis/vis-engine';
import { BlendType, Geometry, Mesh, Program, RenderTarget, utils, Vector2 } from '@sakitam-gis/vis-engine';
import Pass from '../base';
import { littleEndian } from '../../../utils/common';
import vert from '../../../shaders/common.vert.glsl';
import frag from '../../../shaders/particles/update.frag.glsl';
import * as shaderLib from '../../../shaders/shaderLib';
import type { BandType } from '../../../type';
import type { SourceType } from '../../../source';

export interface UpdatePassOptions {
  source: SourceType;
  texture: Texture;
  textureNext: Texture;
  bandType: BandType;
  getParticleNumber: () => number;
  glScale: number;
}

export default class UpdatePass extends Pass<UpdatePassOptions> {
  readonly prerender = true;

  #program: WithNull<Program>;
  #mesh: WithNull<Mesh>;
  #geometry: WithNull<Geometry>;
  #current: WithNull<RenderTarget>;
  #next: WithNull<RenderTarget>;

  #initialize = true;

  #particleRes: number;
  #lastTime = 0;
  #prevBbox: [number, number, number, number] | null = null;
  #frameTick = 0;
  static readonly BLOCKS = 8;
  static readonly FRAMES_PER_BLOCK = 14;

  get cyclePhase(): number {
    const total = UpdatePass.BLOCKS * UpdatePass.FRAMES_PER_BLOCK;
    return (this.#frameTick % total) / total;
  }

  constructor(id: string, renderer: Renderer, options: UpdatePassOptions = {} as UpdatePassOptions) {
    super(id, renderer, options);

    this.initializeRenderTarget();

    this.#program = new Program(renderer, {
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        u_fade_t: {
          value: 0,
        },
        displayRange: {
          value: new Vector2(-Infinity, Infinity),
        },
        u_texture: {
          value: this.options.texture,
        },
        u_textureNext: {
          value: this.options.textureNext,
        },
        u_particles: {
          value: null,
        },
        u_dt: {
          value: 1.0,
        },
        u_prev_bbox: {
          value: [0, 0, 1, 1],
        },
        u_reset_block: {
          value: -1.0,
        },
        u_blocks_count: {
          value: UpdatePass.BLOCKS,
        },
        u_particle_shape: {
          value: 0.0,
        },
      },
      defines: [`RENDER_TYPE ${this.options.bandType}`, `LITTLE_ENDIAN ${littleEndian}`],
      includes: shaderLib,
      blending: BlendType.NoBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    this.#geometry = new Geometry(renderer, {
      position: {
        size: 2,
        data: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      },
      uv: {
        size: 2,
        data: new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      },
      index: {
        size: 1,
        data: new Uint16Array([0, 1, 2, 2, 1, 3]),
      },
    });

    this.#mesh = new Mesh(renderer, {
      mode: renderer.gl.TRIANGLES,
      program: this.#program,
      geometry: this.#geometry,
    });
  }

  #getParticleRes() {
    return Math.ceil(Math.sqrt(this.options.getParticleNumber()));
  }

  resize() {
    const particleRes = this.#getParticleRes();

    this.#current?.resize(particleRes, particleRes);
    this.#next?.resize(particleRes, particleRes);
  }

  get textures() {
    return {
      currentParticles: this.#current?.texture,
      nextParticles: this.#next?.texture,
    };
  }

  setInitialize(state: boolean) {
    this.#initialize = state;
  }

  /**
   * 创建 RenderTarget
   */
  initializeRenderTarget() {
    const particleRes = this.#getParticleRes();

    const particleState = new Float32Array(particleRes ** 2 * 4);
    for (let i = 0; i < particleRes ** 2; i++) {
      const row = Math.trunc(i / particleRes);
      const blockIdx = Math.floor((row / particleRes) * UpdatePass.BLOCKS);
      // Screen-space normalized [0, 1] x [0, 1]
      particleState[i * 4 + 0] = Math.random();
      particleState[i * 4 + 1] = Math.random();
      particleState[i * 4 + 2] = 0.0; // skip first frame jump
      particleState[i * 4 + 3] = blockIdx;
    }

    // @link https://webgl2fundamentals.org/webgl/lessons/webgl-data-textures.html
    const opt = {
      data: particleState,
      width: particleRes,
      height: particleRes,
      minFilter: this.renderer.gl.NEAREST,
      magFilter: this.renderer.gl.NEAREST,
      type: this.renderer.gl.FLOAT,
      format: this.renderer.gl.RGBA,
      internalFormat: this.renderer.isWebGL2
        ? (this.renderer.gl as WebGL2RenderingContext).RGBA32F
        : this.renderer.gl.RGBA,
      stencil: false,
    };

    this.#current = new RenderTarget(this.renderer, {
      ...opt,
      name: 'currentUpdateTexture',
    });
    this.#next = new RenderTarget(this.renderer, {
      ...opt,
      name: 'nextUpdateTexture',
    });
  }

  /**
   * 交换 RenderTarget
   */
  swapRenderTarget() {
    [this.#current, this.#next] = [this.#next, this.#current];
  }

  /**
   * @param rendererParams
   * @param rendererState
   */
  render(rendererParams, rendererState) {
    const attr = this.renderer.attributes;
    const camera = rendererParams.cameras.planeCamera;
    const particleRes = this.#getParticleRes();
    if (!this.#particleRes || this.#particleRes !== particleRes) {
      this.#particleRes = particleRes;
      this.initializeRenderTarget();
      this.#initialize = true;
    }

    if (this.#next) {
      this.#next.bind();
      if (attr.depth && this.#next.depth) {
        this.renderer.state.enable(this.renderer.gl.DEPTH_TEST);
        this.renderer.state.setDepthMask(true);
      }
      this.renderer.setViewport(this.#next.width, this.#next.height);
    }
    if (rendererState && this.#mesh) {
      const uniforms = utils.pick(rendererState, [
        'dataRange',
        'useDisplayRange',
        'displayRange',
        'u_drop_rate',
        'u_drop_rate_bump',
        'u_speed_factor',
        'u_flip_y',
        'u_gl_scale',
      ]);

      Object.keys(uniforms).forEach((key) => {
        if (uniforms[key] !== undefined) {
          this.#mesh?.program.setUniform(key, uniforms[key]);
        }
      });

      const fade = this.options.source?.getFadeTime?.() || 0;
      const now = performance.now();
      const rawDt = this.#lastTime > 0 ? (now - this.#lastTime) / 1000 : 1 / 60;
      this.#lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.005), 0.033) * 60.0;
      this.#frameTick++;
      const resetBlock =
        this.#frameTick % UpdatePass.FRAMES_PER_BLOCK === 0
          ? Math.floor(this.#frameTick / UpdatePass.FRAMES_PER_BLOCK) % UpdatePass.BLOCKS
          : -1.0;
      const extent = rendererState.extent;
      const prevBbox = this.#prevBbox ?? [extent[0], extent[1], extent[2], extent[3]];

      this.#mesh.program.setUniform('u_dt', dt);
      this.#mesh.program.setUniform(
        'u_image_res',
        new Vector2(this.options.texture.width, this.options.texture.height),
      );
      this.#mesh.program.setUniform('u_fade_t', fade);
      this.#mesh.program.setUniform('u_rand_seed', Math.random());
      this.#mesh.program.setUniform('u_particles', this.#current?.texture);
      this.#mesh.program.setUniform('u_bbox', extent);
      this.#mesh.program.setUniform('u_prev_bbox', prevBbox);
      this.#mesh.program.setUniform('u_reset_block', resetBlock);
      this.#mesh.program.setUniform('u_blocks_count', UpdatePass.BLOCKS);
      this.#mesh.program.setUniform('u_particle_shape', rendererState.u_particle_shape ?? 0.0);
      this.#mesh.program.setUniform('u_initialize', this.#initialize);
      this.#mesh.program.setUniform('u_data_bbox', rendererState.sharedState.u_data_bbox);

      if (rendererState.sharedState) {
        rendererState.sharedState.u_cycle_phase = this.cyclePhase;
      }
      this.#prevBbox = [extent[0], extent[1], extent[2], extent[3]];

      this.#mesh.updateMatrix();
      this.#mesh.worldMatrixNeedsUpdate = false;
      this.#mesh.worldMatrix.multiply(camera.worldMatrix, this.#mesh.localMatrix);
      this.#mesh.draw({
        ...rendererParams,
        camera,
      });
    }
    if (this.#next) {
      this.#next.unbind();
    }

    this.#initialize = false;

    this.swapRenderTarget();
  }

  destroy() {
    if (this.#mesh) {
      this.#mesh.destroy();
      this.#mesh = null;
    }

    if (this.#program) {
      this.#program.destroy();
      this.#program = null;
    }

    if (this.#geometry) {
      this.#geometry.destroy();
      this.#geometry = null;
    }

    if (this.#current) {
      this.#current.destroy();
      this.#current = null;
    }

    if (this.#next) {
      this.#next.destroy();
      this.#next = null;
    }
  }
}
