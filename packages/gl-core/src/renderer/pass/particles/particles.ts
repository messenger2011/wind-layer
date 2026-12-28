import type { Renderer, Texture } from '@sakitam-gis/vis-engine';
import { Program, Mesh, Geometry, Vector2, RenderTarget, BlendType } from '@sakitam-gis/vis-engine';
import Pass from '../base';
import { littleEndian } from '../../../utils/common';
import vert from '../../../shaders/particles/draw.vert.glsl';
import frag from '../../../shaders/particles/draw.frag.glsl';
import * as shaderLib from '../../../shaders/shaderLib';
import type { BandType } from '../../../type';
import type { SourceType } from '../../../source';
import type MaskPass from '../mask';

export interface ParticlesPassOptions {
  source: SourceType;
  texture: Texture;
  textureNext: Texture;
  getParticles: () => {
    currentParticles: Texture;
    nextParticles: Texture;
  };
  bandType: BandType;
  getParticleNumber: () => number;
  maskPass?: MaskPass;
}

/**
 * 着色
 */
export default class Particles extends Pass<ParticlesPassOptions> {
  #prerender = true;

  public particleStateResolution: number;

  #privateNumParticles: number;
  #program: WithNull<Program>;
  #mesh: WithNull<Mesh>;
  #geometry: WithNull<Geometry>;
  #screenTexture: WithNull<RenderTarget>;
  #backgroundTexture: WithNull<RenderTarget>;
  #skipFrames = 0;

  constructor(id: string, renderer: Renderer, options: ParticlesPassOptions = {} as ParticlesPassOptions) {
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
        u_resolution: {
          value: new Vector2(1, 1),
        },
        u_particleSize: {
          value: 2.0,
        },
        u_particleShape: {
          value: 0.0,
        },
        u_particlesRes: {
          value: 0,
        },
        u_cycle_phase: {
          value: 0.0,
        },
        u_blocks_count: {
          value: 8.0,
        },
      },
      defines: [`RENDER_TYPE ${this.options.bandType}`, `LITTLE_ENDIAN ${littleEndian}`],
      includes: shaderLib,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: BlendType.CustomBlending,
      blendFunc: {
        src: this.renderer.gl.SRC_ALPHA,
        dst: this.renderer.gl.ONE_MINUS_SRC_ALPHA,
        srcAlpha: this.renderer.gl.ONE,
        dstAlpha: this.renderer.gl.ONE_MINUS_SRC_ALPHA,
      },
      blendEquation: {
        modeAlpha: this.renderer.gl.FUNC_ADD,
        modeRGB: this.renderer.gl.FUNC_ADD,
      },
    });

    const { particleCorners, particleReferences } = this.getParticleBuffer();

    this.#geometry = new Geometry(renderer, {
      a_corner: {
        size: 2,
        data: particleCorners,
      },
      reference: {
        size: 2,
        data: particleReferences,
      },
    });

    this.#mesh = new Mesh(renderer, {
      mode: renderer.gl.TRIANGLES,
      program: this.#program,
      geometry: this.#geometry,
    });
  }

  get prerender() {
    return this.#prerender;
  }

  set prerender(prerender) {
    this.#prerender = prerender;
  }

  get textures() {
    return {
      screenTexture: this.#screenTexture?.texture,
      backgroundTexture: this.#backgroundTexture?.texture,
    };
  }

  get renderTarget() {
    return this.#prerender && this.#screenTexture;
  }

  setSkipFrames(frames: number) {
    this.#skipFrames = Math.max(this.#skipFrames, frames);
  }

  resetParticles() {
    this.#screenTexture?.clear();
    this.#backgroundTexture?.clear();
    this.#skipFrames = Math.max(this.#skipFrames, 2);
  }

  getParticleBuffer() {
    const particleRes = Math.ceil(Math.sqrt(this.options.getParticleNumber()));
    this.particleStateResolution = particleRes;
    this.#privateNumParticles = particleRes * particleRes;
    const count = this.#privateNumParticles;
    const vertexCount = count * 6;
    const particleCorners = new Float32Array(vertexCount * 2);
    const particleReferences = new Float32Array(vertexCount * 2);

    const corners = [
      0, -1,
      0, 1,
      1, -1,
      1, -1,
      0, 1,
      1, 1,
    ];

    for (let i = 0; i < count; i++) {
      const t = ((i % particleRes) + 0.5) / particleRes;
      const a = (Math.trunc(i / particleRes) + 0.5) / particleRes;
      const base = i * 12;
      for (let v = 0; v < 6; v++) {
        particleReferences[base + v * 2 + 0] = t;
        particleReferences[base + v * 2 + 1] = a;
        particleCorners[base + v * 2 + 0] = corners[v * 2 + 0];
        particleCorners[base + v * 2 + 1] = corners[v * 2 + 1];
      }
    }

    return { particleCorners, particleReferences };
  }

  /**
   * 创建 RenderTarget
   */
  initializeRenderTarget() {
    // @link https://webgl2fundamentals.org/webgl/lessons/webgl-data-textures.html
    const dpr = Math.min(this.renderer.attributes?.dpr || 1, 2);
    const width = Math.max(1, Math.round(this.renderer.width * dpr));
    const height = Math.max(1, Math.round(this.renderer.height * dpr));
    const opt = {
      width,
      height,
      minFilter: this.renderer.gl.LINEAR,
      magFilter: this.renderer.gl.LINEAR,
      type: this.renderer.gl.UNSIGNED_BYTE,
      format: this.renderer.gl.RGBA,
      stencil: true,
      premultipliedAlpha: false,
    };

    this.#screenTexture = new RenderTarget(this.renderer, {
      ...opt,
      name: 'screenTexture',
    });
    this.#backgroundTexture = new RenderTarget(this.renderer, {
      ...opt,
      name: 'backgroundTexture',
    });
  }

  /**
   * 交换 RenderTarget
   */
  swapRenderTarget() {
    [this.#screenTexture, this.#backgroundTexture] = [this.#backgroundTexture, this.#screenTexture];
  }

  /**
   * @param rendererParams
   * @param rendererState
   */
  render(rendererParams, rendererState) {
    const dpr = Math.min(this.renderer.attributes?.dpr || 1, 2);
    const targetW = Math.max(1, Math.round(this.renderer.width * dpr));
    const targetH = Math.max(1, Math.round(this.renderer.height * dpr));
    if (this.#screenTexture && (this.#screenTexture.width !== targetW || this.#screenTexture.height !== targetH)) {
      this.#screenTexture.resize(targetW, targetH);
      this.#backgroundTexture?.resize(targetW, targetH);
      this.resetParticles();
    }

    const nextRes = Math.ceil(Math.sqrt(this.options.getParticleNumber()));
    if (nextRes !== this.particleStateResolution && this.#program) {
      const { particleCorners, particleReferences } = this.getParticleBuffer();
      this.#geometry?.destroy();
      this.#geometry = new Geometry(this.renderer, {
        a_corner: { size: 2, data: particleCorners },
        reference: { size: 2, data: particleReferences },
      });
      this.#mesh = new Mesh(this.renderer, {
        mode: this.renderer.gl.TRIANGLES,
        program: this.#program,
        geometry: this.#geometry,
      });
      this.resetParticles();
    }

    if (this.#skipFrames > 0) {
      this.#skipFrames--;
      return;
    }

    let vpW = targetW;
    let vpH = targetH;
    if (this.renderTarget) {
      this.renderTarget.bind();
      vpW = this.renderTarget.width;
      vpH = this.renderTarget.height;
      this.renderer.setViewport(vpW, vpH);
    } else {
      const attr = this.renderer.attributes;
      vpW = this.renderer.width * attr.dpr;
      vpH = this.renderer.height * attr.dpr;
      this.renderer.setViewport(vpW, vpH);
    }
    const { camera } = rendererParams.cameras;

    let stencil;

    if (this.maskPass) {
      stencil = this.maskPass.render(rendererParams, rendererState);
    }

    if (rendererState && this.#mesh) {
      this.#mesh.program.setUniform('u_resolution', new Vector2(vpW, vpH));
      this.#mesh.program.setUniform(
        'u_image_res',
        new Vector2(this.options.texture.width, this.options.texture.height),
      );
      const fade = this.options.source?.getFadeTime?.() || 0;
      this.#mesh.program.setUniform('u_fade_t', fade);
      this.#mesh.program.setUniform('u_colorRamp', rendererState.colorRampTexture);
      this.#mesh.program.setUniform('u_colorRange', rendererState.colorRange);

      const particleTextures = this.options.getParticles();

      this.#mesh.program.setUniform('u_particles', particleTextures.currentParticles);
      this.#mesh.program.setUniform('u_particles_next', particleTextures.nextParticles);
      this.#mesh.program.setUniform('u_particlesRes', this.#privateNumParticles);
      this.#mesh.program.setUniform('u_cycle_phase', rendererState.sharedState?.u_cycle_phase ?? 0.0);
      this.#mesh.program.setUniform('u_blocks_count', 8.0);

      const sharedState = rendererState.sharedState;

      this.#mesh.program.setUniform('u_bbox', rendererState.extent);
      this.#mesh.program.setUniform('u_data_bbox', sharedState.u_data_bbox);

      this.#mesh.program.setUniform('u_flip_y', rendererState.u_flip_y);
      this.#mesh.program.setUniform('u_gl_scale', rendererState.u_gl_scale);
      if (rendererState.u_particle_size !== undefined) {
        const canvas = this.renderer.gl.canvas as HTMLCanvasElement;
        const cssW = canvas?.clientWidth || this.renderer.width || 1;
        const canvasW = canvas?.width || this.renderer.width || 1;
        const pixelRatio = Math.max(1, Math.min(canvasW / cssW, 3));
        this.#mesh.program.setUniform('u_particleSize', rendererState.u_particle_size * pixelRatio);
      }
      if (rendererState.u_particle_shape !== undefined) {
        this.#mesh.program.setUniform('u_particleShape', rendererState.u_particle_shape);
      }

      this.#mesh.updateMatrix();
      this.#mesh.worldMatrixNeedsUpdate = false;
      this.#mesh.worldMatrix.multiply(rendererParams.scene.worldMatrix, this.#mesh.localMatrix);

      this.#mesh.draw({
        ...rendererParams,
        camera,
      });
    }

    if (!stencil) {
      this.renderer.state.disable(this.renderer.gl.STENCIL_TEST);
    }

    if (this.renderTarget) {
      this.renderTarget.unbind();
    }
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

    if (this.#screenTexture) {
      this.#screenTexture.destroy();
      this.#screenTexture = null;
    }

    if (this.#backgroundTexture) {
      this.#backgroundTexture.destroy();
      this.#backgroundTexture = null;
    }
  }
}
