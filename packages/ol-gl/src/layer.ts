import { Matrix4, OrthographicCamera, Renderer, Scene, Vector3, highPrecision, utils } from '@sakitam-gis/vis-engine';
import type { SourceType, UserOptions } from 'wind-gl-core';
import { BaseLayer, LayerSourceType, RenderType, TileID } from 'wind-gl-core';
import {
  WORLD_SIZE,
  createTileID,
  epsg3857ToMercator,
  expandTiles,
  getTileBounds,
  getTileProjBounds,
} from './utils/mercator';

highPrecision(true);

export interface OlWindLayerConfig {
  id: string;
  source: SourceType;
  options: UserOptions;
}

export interface OlWindControllerOptions {
  layers: OlWindLayerConfig[];
  pixelRatio?: number;
}

export class OlWindController {
  public canvas: HTMLCanvasElement;
  public gl: WebGL2RenderingContext | WebGLRenderingContext | null = null;
  public renderer: Renderer | null = null;
  public scene: Scene;
  public camera: OrthographicCamera;
  public planeCamera: OrthographicCamera;

  private configs: OlWindLayerConfig[];
  private baseLayers: BaseLayer[] = [];
  private olMap: any = null;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private currentResolution = 1;
  private currentExtent: [number, number, number, number] = [0, 0, 1, 1];
  private currentZoom = 0;
  private wasInteracting = false;
  private lastViewKey = '';

  private onMoveStart = () => {
    this.wasInteracting = true;
    for (const layer of this.baseLayers) {
      layer.moveStart();
    }
  };

  private onMoveEnd = () => {
    this.wasInteracting = false;
    for (const layer of this.baseLayers) {
      layer.moveEnd();
    }
    this.requestRepaint();
  };

  constructor(options: OlWindControllerOptions) {
    this.configs = options.layers || [];
    this.canvas = document.createElement('canvas');
    this.canvas.style.position = 'absolute';
    this.canvas.style.top = '0';
    this.canvas.style.left = '0';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.pointerEvents = 'none';

    this.scene = new Scene();
    this.scene.matrixAutoUpdate = false;

    this.camera = new OrthographicCamera(-1, 1, 1, -1, -100, 100);
    this.camera.matrixAutoUpdate = false;
    this.planeCamera = new OrthographicCamera(0, 1, 1, 0, 0, 1);

    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      stencil: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    }) as WebGL2RenderingContext | null;

    if (!gl) {
      throw new Error('[OlWindController] Failed to create WebGL2 context');
    }

    this.gl = gl;
    this.renderer = new Renderer(gl, {
      autoClear: false,
      dpr: options.pixelRatio ?? (typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1),
      extensions: [
        'OES_texture_float',
        'OES_texture_float_linear',
        'WEBGL_color_buffer_float',
        'EXT_color_buffer_float',
      ],
    });

    for (const cfg of this.configs) {
      const baseLayer = this.createBaseLayer(cfg);
      this.baseLayers.push(baseLayer);
    }
  }

  private requestRepaint() {
    if (this.olMap?.render) {
      this.olMap.render();
    }
  }

  private createBaseLayer(cfg: OlWindLayerConfig): BaseLayer {
    return new BaseLayer(
      cfg.source,
      {
        renderer: this.renderer!,
        scene: this.scene,
      },
      {
        ...cfg.options,
        getZoom: () => this.currentZoom,
        triggerRepaint: () => this.requestRepaint(),
        getTileProjSize: (z: number) => {
          const w = 1 / Math.pow(2, z);
          return [w, w];
        },
        getPixelsToUnits: (): [number, number] => {
          const worldPx = WORLD_SIZE / Math.max(this.currentResolution, 1e-6);
          return [1 / worldPx, 1 / worldPx];
        },
        getExtent: () => this.currentExtent,
        getViewTiles: (source: SourceType, renderType: RenderType) => {
          const minZoom = (source as any).minZoom ?? 0;
          const maxZoom = (source as any).maxZoom ?? 22;
          const roundZoom = Boolean((source as any).roundZoom);
          const wrapX = Boolean((source as any).wrapX);

          const rawZ = roundZoom ? Math.round(this.currentZoom) : Math.floor(this.currentZoom);
          const z = utils.clamp(rawZ, minZoom, maxZoom);
          const numTiles = Math.pow(2, z);

          const [x0, y0, x1, y1] = this.currentExtent;
          const tx0 = Math.floor(x0 * numTiles);
          const tx1 = Math.floor(x1 * numTiles);
          const ty0 = utils.clamp(Math.floor(y0 * numTiles), 0, numTiles - 1);
          const ty1 = utils.clamp(Math.floor(y1 * numTiles), 0, numTiles - 1);

          const tiles: TileID[] = [];
          for (let tx = tx0; tx <= tx1; tx++) {
            const wrap = Math.floor(tx / numTiles);
            if (!wrapX && wrap !== 0) continue;
            for (let ty = ty0; ty <= ty1; ty++) {
              tiles.push(createTileID(z, tx, ty, wrap));
            }
          }

          if (renderType === RenderType.particles && tiles.length > 0) {
            tiles.push(...expandTiles(tiles));
          }

          // Keep TypeScript happy when LayerSourceType is imported
          void LayerSourceType;
          void getTileBounds;
          void getTileProjBounds;
          return tiles;
        },
      },
    );
  }

  public attach(olMap: any) {
    if (this.olMap === olMap) return;
    this.detach();
    this.olMap = olMap;
    if (olMap?.on) {
      olMap.on('movestart', this.onMoveStart);
      olMap.on('moveend', this.onMoveEnd);
    }
  }

  public detach() {
    if (this.olMap?.un) {
      this.olMap.un('movestart', this.onMoveStart);
      this.olMap.un('moveend', this.onMoveEnd);
    }
    this.olMap = null;
  }

  public getBaseLayers(): BaseLayer[] {
    return this.baseLayers;
  }

  public renderFrame(frameState: any): HTMLElement {
    if (!this.renderer || !this.gl || !frameState) return this.canvas;

    const size: [number, number] = frameState.size || [0, 0];
    const width = Math.max(1, Math.round(size[0]));
    const height = Math.max(1, Math.round(size[1]));
    const dpr = Math.min(frameState.pixelRatio || 1, 2);

    if (width !== this.width || height !== this.height || dpr !== this.dpr) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      this.lastViewKey = '';
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      this.renderer.attributes.dpr = dpr;
      this.renderer.setSize(width, height);
      for (const layer of this.baseLayers) {
        layer.resize(width, height);
      }
    }

    const viewState = frameState.viewState;
    const resolution: number = viewState.resolution;
    const rotation: number = viewState.rotation || 0;
    const center3857: [number, number] = viewState.center;
    const centerMerc = epsg3857ToMercator(center3857[0], center3857[1]);

    this.currentResolution = resolution;
    this.currentZoom = Math.log2(WORLD_SIZE / (256 * resolution));

    // Compute visible Mercator [0..1] extent (x may extend outside [0..1] when wrapped)
    const ext = frameState.extent as [number, number, number, number] | undefined;
    if (ext) {
      const pTopLeft = epsg3857ToMercator(ext[0], ext[3]);
      const pBottomRight = epsg3857ToMercator(ext[2], ext[1]);
      this.currentExtent = [
        pTopLeft.x,
        utils.clamp(pTopLeft.y, 0, 1),
        pBottomRight.x,
        utils.clamp(pBottomRight.y, 0, 1),
      ];
    }

    // Track OL interaction/animation hints as fallback for movestart/moveend
    const hints = frameState.viewHints || [0, 0];
    const isInteracting = Boolean(hints[0] || hints[1] || frameState.animate);
    if (isInteracting && !this.wasInteracting) {
      this.onMoveStart();
    } else if (!isInteracting && this.wasInteracting) {
      this.onMoveEnd();
    }

    // Sync projection and world matrix: Mercator [0..1] -> CSS px centered at (0,0) -> clip space
    this.camera.projectionMatrix.orthographic(-width / 2, width / 2, height / 2, -height / 2, -100, 100);
    this.camera.worldMatrix.copy(new Matrix4());

    const worldSizePx = WORLD_SIZE / resolution;
    const translateToCenter = new Matrix4().fromTranslation(new Vector3(-centerMerc.x, -centerMerc.y, 0));
    const scaleToPx = new Matrix4().fromScale(new Vector3(worldSizePx, -worldSizePx, 1));
    const rotate = new Matrix4().fromRotationZ(rotation);

    const worldMat = new Matrix4();
    worldMat.multiply(rotate);
    worldMat.multiply(scaleToPx);
    worldMat.multiply(translateToCenter);
    this.scene.worldMatrix.copy(worldMat);
    this.scene.worldMatrixNeedsUpdate = false;

    // Wrapped worlds overlapping current extent
    const w0 = Math.floor(this.currentExtent[0]);
    const w1 = Math.floor(this.currentExtent[2]);
    const worlds: number[] = [0];
    for (let w = w0; w <= w1; w++) {
      if (w !== 0) worlds.push(w);
    }

    // Update tiles only when viewport changes, and once per shared source
    // (preferring the particles layer so neighbor expandTiles are preserved).
    const zKey = Math.floor(this.currentZoom);
    const nTiles = Math.pow(2, Math.max(0, zKey));
    const viewKey = `${zKey}|${Math.floor(this.currentExtent[0] * nTiles)},${Math.floor(this.currentExtent[1] * nTiles)},${Math.floor(this.currentExtent[2] * nTiles)},${Math.floor(this.currentExtent[3] * nTiles)}`;
    if (viewKey !== this.lastViewKey) {
      this.lastViewKey = viewKey;
      const sourceToLayer = new Map<SourceType, BaseLayer>();
      for (let i = 0; i < this.baseLayers.length; i++) {
        const cfg = this.configs[i]!;
        const layer = this.baseLayers[i]!;
        const existing = sourceToLayer.get(cfg.source);
        if (!existing || cfg.options.renderType === RenderType.particles) {
          sourceToLayer.set(cfg.source, layer);
        }
      }
      for (const layer of sourceToLayer.values()) {
        layer.update();
      }
    }

    for (const layer of this.baseLayers) {
      layer.prerender({
        worlds,
        camera: this.camera,
        planeCamera: this.planeCamera,
      });
    }

    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    for (const layer of this.baseLayers) {
      layer.render({
        worlds,
        camera: this.camera,
        planeCamera: this.planeCamera,
      });
    }

    return this.canvas;
  }

  public destroy() {
    this.detach();
    for (const layer of this.baseLayers) {
      layer.destroy();
    }
    this.baseLayers = [];
    this.renderer = null;
    this.gl = null;
  }
}

/**
 * Helper to wrap `OlWindController` into an OpenLayers `ol/layer/Layer` subclass
 * without bundling OpenLayers inside `@sakitam-gis/ol-wind`.
 */
export function createOlWindLayer(OlLayerClass: any, options: OlWindControllerOptions) {
  const controller = new OlWindController(options);
  class OlWindLayer extends OlLayerClass {
    public controller = controller;

    constructor() {
      super({});
    }

    render(frameState: any) {
      return controller.renderFrame(frameState);
    }

    setMapInternal(map: any) {
      super.setMapInternal(map);
      if (map) controller.attach(map);
      else controller.detach();
    }

    disposeInternal() {
      controller.destroy();
      super.disposeInternal();
    }
  }
  return new OlWindLayer();
}
