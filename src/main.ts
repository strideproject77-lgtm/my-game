import './style.css';
import { GameEngine } from './game/GameEngine.ts';
import { HUD } from './ui/HUD.ts';
import { ModalManager } from './ui/Modals.ts';

function installMobileBrowserGuards(): void {
  const preventGesture = (event: Event) => event.preventDefault();
  document.addEventListener('dblclick', preventGesture, { passive: false });
  document.addEventListener('gesturestart', preventGesture, { passive: false } as AddEventListenerOptions);
  document.addEventListener('gesturechange', preventGesture, { passive: false } as AddEventListenerOptions);
  document.addEventListener('gestureend', preventGesture, { passive: false } as AddEventListenerOptions);
  // iOS Safari may begin pinch zoom before dynamically-created canvas styles apply.
  const blockMultiTouch = (event: TouchEvent) => {
    if (event.touches.length > 1 && event.cancelable) event.preventDefault();
  };
  document.addEventListener('touchstart', blockMultiTouch, { capture: true, passive: false });
  document.addEventListener('touchmove', blockMultiTouch, { capture: true, passive: false });
  let lastTapAt = 0;
  document.addEventListener('touchend', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, [contenteditable="true"]')) return;
    const now = performance.now();
    if (now - lastTapAt < 420 && event.cancelable) event.preventDefault();
    lastTapAt = now;
  }, { capture: true, passive: false });
  document.addEventListener('wheel', (event) => {
    if (event.ctrlKey && event.cancelable) event.preventDefault();
  }, { capture: true, passive: false });
  document.addEventListener('dragstart', preventGesture, true);
  document.addEventListener('selectstart', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('input, textarea, [contenteditable="true"]')) event.preventDefault();
  }, true);
  document.addEventListener('contextmenu', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target?.closest('input, textarea, [contenteditable="true"]')) event.preventDefault();
  }, true);
}

function bootstrap(): void {
  const viewport = document.getElementById('viewport');
  const uiRoot = document.getElementById('ui-root');
  if (!viewport || !uiRoot) return;

  const engine = new GameEngine(viewport);
  const modals = new ModalManager(uiRoot, engine);

  const hud = new HUD(uiRoot, {
    onOpenGarage: () => modals.openGarage('cars'),
    onOpenMap: () => modals.openMapAndRaces(),
    onOpenMultiplayer: () => modals.openMultiplayer(),
    onOpenMarketplace: () => void modals.openMarketplace(),
    onOpenSettings: () => modals.openSettings(),
    onCycleCamera: () => engine.setCameraMode(),
    onResetRoad: () => engine.resetToNearestRoad(),
    onQuitRace: () => engine.quitRace(),
    onTouch: (partial) => engine.input.setTouchValues(partial),
    onShiftUp: () => engine.input.triggerAction('shiftUp'),
    onShiftDown: () => engine.input.triggerAction('shiftDown')
  });

  engine.input.onGlobalHotkey = (action) => {
    if (modals.isOpen()) {
      modals.close();
      return;
    }
    if (action === 'map') modals.openMapAndRaces();
    else if (action === 'garage') modals.openGarage('cars');
  };

  engine.onToast = (msg) => hud.showToast(msg);
  engine.onRaceResult = (res) => modals.showRaceResult(res);
  engine.onTelemetry = (eng) => hud.update(eng);

  // Expose read-only diagnostic handle for automated Playwright verification
  (window as unknown as Record<string, unknown>).__KAZE_GAME__ = {
    getState: () => ({
      speedKmh: engine.playerPhysics.state.speedKmh,
      rpm: engine.playerPhysics.state.rpm,
      gear: engine.playerPhysics.state.gear,
      pos: engine.playerPhysics.state.position,
      boostBar: engine.playerPhysics.state.boostBar,
      camera: engine.cameraSystem.mode,
      credits: engine.save.credits,
      pi: engine.activeSpec.ratingPI,
      carName: engine.activeSpec.base.name,
      fps: engine.getFps(),
      racePhase: engine.raceManager.phase,
      district: engine.getDistrictName()
    }),
    setWeather: (w: 'clear' | 'rain' | 'storm' | 'fog') => engine.setWeather(w),
    setTime: (h: number) => engine.setTimeOfDay(h)
  };

  engine.start();
}

bootstrap();
