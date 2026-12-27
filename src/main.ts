import './style.css';
import { loadMorphicAssets } from './assets/assetLoader';
import { GameEngine } from './game/GameEngine';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const statusEl = document.getElementById('asset-load-status');

  const assets = await loadMorphicAssets((loaded, total) => {
    if (statusEl) statusEl.textContent = `loading ${loaded}/${total}...`;
  });

  new GameEngine(canvas, assets);
}

void bootstrap();
