// Each row contains the English and Russian text. Translation values are always
// assigned with textContent or setAttribute, including device names and driver errors.
export const messages = {
  title: ["VeyloHand · SteamVR hand tracking", "VeyloHand · Трекинг рук в SteamVR"],
  subtitle: ["Hand tracking for SteamVR", "Трекинг рук для SteamVR"],
  language: ["Language", "Язык"],
  theme: ["Theme", "Тема"],
  system: ["System", "Системная"],
  dark: ["Dark", "Тёмная"],
  light: ["Light", "Светлая"],
  forest: ["Forest", "Лес"],
  gray: ["Gray", "Серая"],
  custom: ["Custom", "Своя"],
  colors: ["Colors", "Цвета"],
  editColors: ["Customize colors", "Настройка цветов"],
  livePreview: ["Changes are previewed until you save.", "Изменения сразу видны в окне программы."],
  baseTheme: ["Base theme", "Основа"],
  resetColors: ["Reset colors", "Сбросить цвета"],
  cancelColors: ["Cancel", "Отмена"],
  saveColors: ["Save palette", "Сохранить палитру"],
  colorHint: ["Pick a color or enter a HEX code.", "Нажмите на цвет или введите HEX-код."],
  colorError: ["Use six hexadecimal digits, e.g. #76CBFF.", "Нужны шесть символов HEX, например #76CBFF."],
  lowContrast: ["Low contrast. Some details may be hard to see.", "Низкий контраст. Некоторые детали могут быть плохо видны."],
  interfaceColors: ["Interface", "Интерфейс"],
  iconColors: ["App icon", "Значок приложения"],
  matchAccent: ["Use primary color", "Как основной цвет"],
  handColors: ["Tracking markers", "Маркеры трекинга"],
  accent: ["Primary", "Основной"],
  accent2: ["Secondary", "Дополнительный"],
  bg: ["Background", "Фон окна"],
  panel: ["Panels", "Панели"],
  ink: ["Text", "Текст"],
  secondary: ["Hints", "Подсказки"],
  palm: ["Palm", "Ладонь"],
  tile: ["Icon background", "Фон значка"],
  leftHand: ["Left hand", "Левая рука"],
  rightHand: ["Right hand", "Правая рука"],
  panelSettings: ["Settings", "Настройки"],
  tabTracking: ["Tracking", "Трекинг"],
  tabControls: ["Controls", "Управление"],
  tabMore: ["More", "Ещё"],
  controller: ["Controller", "Контроллер"],
  resetTilt: ["Reset tilt", "Сбросить наклон"],
  checking: ["Checking VMT…", "Проверка VMT…"],
  fpsTitle: ["Processed frames per second and average detection time", "Кадров в секунду и среднее время распознавания"],
  loadingAI: ["Loading AI…", "Загрузка ИИ…"],
  aiIdle: ["AI idle", "ИИ на паузе"],
  checkingDriver: ["Checking driver…", "Проверка драйвера…"],
  driverRequired: ["Set up VMT v0.15 for SteamVR", "Настройка VMT v0.15 для SteamVR"],
  installVmt: ["Download and install VMT v0.15", "Скачать и установить VMT v0.15"],
  enableVmt: ["Enable VMT in SteamVR", "Включить VMT в SteamVR"],
  recheck: ["Check again", "Проверить"],
  initializing: ["Starting MediaPipe and cameras…", "Подготовка MediaPipe и камер…"],
  start: ["▶ Start tracking", "▶ Запустить трекинг"],
  stop: ["⏹ Stop tracking", "⏹ Остановить"],
  calibrate: ["Center hands", "Центрировать"],
  quickMode: ["{mode}", "{mode}"],
  center: ["Center", "Центр"],
  viewModes: ["Preview", "Предпросмотр"],
  poseView: ["VR view", "Вид в VR"],
  poseHelp: ["Preview outgoing controller poses without SteamVR. Press V to switch views.", "Показывает позы контроллеров до отправки в SteamVR. Клавиша V меняет вид."],
  handTracked: ["Hand detected", "Рука в кадре"],
  handNotTracked: ["Hand not detected", "Рука не обнаружена"],
  leftHeld: ["Left · grip held", "Левая · хват"],
  rightHeld: ["Right · grip held", "Правая · хват"],
  handHeld: ["Hand out of view. Show an open hand or press Esc to release.", "Рука вне кадра. Покажите раскрытую кисть или нажмите Esc, чтобы отпустить предмет."],
  clipHeld: ["Hand out of view. Showing its last grip.", "Кисть вне кадра. Показан последний хват."],
  handStyle: ["Hand display in VR view", "Отображение кистей в виде VR"],
  handRealistic: ["3D hands", "3D-руки"],
  handSkeleton: ["Skeleton", "Скелет"],
  viewAngle: ["Viewing angle", "Ракурс"],
  viewMirror: ["Mirror", "Зеркало"],
  viewBack: ["Back", "Сзади"],
  viewFront: ["Front", "Спереди"],
  viewLeft: ["Left side", "Слева"],
  viewRight: ["Right side", "Справа"],
  viewTop: ["Top", "Сверху"],
  viewOrbit: ["Custom", "Свой угол"],
  addCube: ["+ Cube", "+ Куб"],
  clearCubes: ["Clear", "Очистить"],
  sceneScenario: ["Test scene", "Тестовая сцена"],
  sceneScenarioHelp: ["Choose a test scene to replace the current cubes.", "Выберите тестовую сцену. Она заменит текущие кубы."],
  scenarioFree: ["Free play", "Свободная сцена"],
  scenarioCollision: ["Collision", "Столкновение"],
  scenarioStack: ["Stack", "Башня"],
  scenarioKnockdown: ["Knockdown", "Сбить башню"],
  scenarioThrow: ["Throw", "Бросок"],
  scenarioSpin: ["Spin", "Вращение"],
  sceneRestart: ["Restart", "Заново"],
  sceneRestartHelp: ["Reset the selected scene. Pause first to inspect the starting positions.", "Начать выбранную сцену заново. Включите паузу перед сбросом, чтобы увидеть первый кадр."],
  scenePause: ["Pause", "Пауза"],
  sceneResume: ["Resume", "Продолжить"],
  scenePauseHelp: ["Pause or resume the cubes. Hand tracking stays live.", "Остановить или продолжить движение кубов. Трекинг рук остаётся включённым."],
  scenePausedHint: ["Cubes paused. Drag to rotate the view.", "Кубы на паузе. Тяните мышью, чтобы сменить ракурс."],
  sceneStep: ["Step", "Шаг"],
  sceneStepHelp: ["Advance paused physics by 1/30 second.", "На паузе продвинуть сцену на 1/30 секунды."],
  sceneSlowHelp: ["Run cube physics at quarter speed", "Замедлить движение кубов в четыре раза"],
  cubeHelp: ["Grab with a fist and turn your wrist. Left-drag to move, right-drag to rotate, Shift + right-drag to roll. Scroll down to bring the cube closer, up to push it away. Release in motion to throw.", "Возьмите куб кулаком и поверните кисть. Тяните левой кнопкой, чтобы перемещать, правой — чтобы вращать. Shift + правая кнопка крутит куб вокруг оси взгляда. Колесо вниз приближает куб, вверх отдаляет. Отпустите в движении для броска."],
  orbitHelp: ["Drag the background to rotate the view.", "Тяните за фон, чтобы вращать вид."],
  grabHelp: ["Turn your fist or right-drag. Hold Shift to roll.", "Вращайте кулаком или ПКМ. С Shift — вокруг оси взгляда."],
  mouseHelp: ["Left-drag to move, right-drag to rotate. Shift to roll.", "ЛКМ двигает, ПКМ вращает. С Shift — вокруг оси взгляда."],
  cubeLimit: ["Limit reached. Clear cubes to start over.", "Достигнут лимит. Нажмите «Очистить», чтобы начать заново."],
  poseEmpty: ["No hands in frame", "Рук в кадре нет"],
  autoCenter: ["Calibrate both hands", "Калибровка двух рук"],
  autoCenterHelp: ["Hold both hands in a comfortable position for a moment. Esc cancels.", "Ненадолго задержите обе руки в удобном положении. Esc отменяет калибровку."],
  cancelCenter: ["Cancel", "Отменить"],
  holdBoth: ["Show both hands in the frame.", "Покажите обе руки в кадре."],
  holdApart: ["Move your hands a little further apart.", "Немного разведите руки в стороны."],
  holdStill: ["Keep both hands still…", "Держите обе руки неподвижно…"],
  holdComplete: ["Center set for both hands", "Центр по двум рукам установлен"],
  holdTimeout: ["No stable pose. Previous center kept.", "Не удалось поймать устойчивую позу. Центр не изменён."],
  fastCenter: ["Quick center using visible hands", "Быстрый центр по видимым рукам"],
  keyView: ["Switch camera and VR views", "Сменить вид камеры и VR"],
  centerValues: ["Center · x={x}, y={y}, d={d} m", "Центр · x={x}, y={y}, d={d} м"],
  unnamedCamera: ["#{index} · Camera {index}", "#{index} · Камера {index}"],
  camera: ["Camera", "Камера"],
  openVideo: ["Check a video", "Проверить видео"],
  openVideoHelp: ["Choose a local recording to compare it with VR view. This stops live tracking.", "Сравните запись с видом в VR. После выбора файла трекинг с камеры остановится."],
  replayTitle: ["Video check", "Проверка по видео"],
  replaySource: ["Video with hand markers", "Запись с метками рук"],
  replayInfo: ["Live tracking is stopped. Video stays on this PC. Changes only affect this clip. No poses go to SteamVR.", "Камера остановлена. Видео обрабатывается на этом ПК. Настройки действуют только для записи. Позы не уходят в SteamVR."],
  clipOptions: ["Video settings", "Настройки для записи"],
  clipMount: ["Camera position", "Расположение камеры"],
  clipDesk: ["Desk", "На столе"],
  clipHmd: ["Headset", "На шлеме"],
  clipWide: ["0.5×", "0,5×"],
  clipMirrored: ["Mirrored input", "Запись зеркальная"],
  clipReset: ["Restore", "Вернуть"],
  clipResetHelp: ["Restore camera settings and center for this video", "Вернуть исходные настройки и центр камеры для этой записи"],
  clipRecenter: ["Camera or lens changed. Center this video again.", "Параметры камеры изменились. Задайте центр записи заново."],
  clipMirrorHelp: ["Use if the recording itself is mirrored. This resets the video center.", "Включите, если сама запись зеркальная. Центр записи сбросится."],
  replayClose: ["Close video", "Закрыть видео"],
  replayCenter: ["Center this video", "Задать центр записи"],
  replayHint: ["Center on a comfortable pose. This only affects the current video.", "Выберите удобную позу и задайте центр. Он действует только для этой записи."],
  replayCentered: ["Video centered. Your camera settings are unchanged.", "Центр для записи установлен. Настройки камеры сохранены без изменений."],
  replayFinished: ["Video closed. Click “Start tracking” to use the camera again.", "Видео закрыто. Чтобы вернуться к камере, нажмите «Запустить трекинг»."],
  replayError: ["Could not read this video. Try an MP4 (H.264) or WebM file.", "Не удалось прочитать видео. Попробуйте MP4 (H.264) или WebM."],
  replayDetectorError: ["Video analysis failed. {error}", "Ошибка анализа видео. {error}"],
  playVideo: ["Play", "Смотреть"],
  pauseVideo: ["Pause", "Пауза"],
  repeatVideo: ["Replay", "Ещё раз"],
  stepBack: ["Pause and move back 0.1 seconds", "Пауза и шаг назад на 0,1 секунды"],
  stepForward: ["Pause and move forward 0.1 seconds", "Пауза и шаг вперёд на 0,1 секунды"],
  seekVideo: ["Video position", "Позиция в видео"],
  videoSpeed: ["Playback speed", "Скорость просмотра"],
  refreshCameras: ["Refresh camera list", "Обновить список камер"],
  cameraHint: ["Choose a camera or press N to switch", "Выберите камеру или нажмите N для переключения"],
  preview: ["Preview up to 30 FPS", "Предпросмотр до 30 FPS"],
  modeOptics: ["Tracking and lens", "Трекинг и оптика"],
  mode: ["Controller mode", "Режим контроллера"],
  hands: ["HANDS · 3D", "HANDS · 3D"],
  wand: ["WAND · Menu", "WAND · Меню"],
  stabilization: ["Stabilization", "Стабилизация"],
  low: ["Low", "Низкая"],
  med: ["Medium", "Средняя"],
  high: ["High", "Высокая"],
  lens: ["Lens", "Объектив"],
  wide: ["0.5× Wide", "0,5× Широкий"],
  normal: ["1× Standard", "1× Обычный"],
  space: ["Reference space", "Привязка"],
  auto: ["Auto", "Авто"],
  hmd: ["Headset", "Шлем"],
  room: ["Room", "Комната"],
  alignDesk: ["Align to headset", "Выровнять по шлему"],
  resetHeading: ["Reset direction", "Сбросить направление"],
  headingOffline: ["Connect your headset and VMT to align the room with your desk.", "Подключите шлем и VMT, чтобы задать направление на монитор."],
  headingHint: ["If your hands move sideways when you reach forward in a game, face the monitor and click Align to headset.", "Если тянетесь к монитору, а в игре руки уходят вбок, направьте шлем на монитор и нажмите «Выровнять по шлему»."],
  headingMeasuring: ["Keep the headset still, facing the monitor…", "Удерживайте шлем неподвижно, лицом к монитору…"],
  headingDone: ["Forward aligned · {angle}°. This lasts until disconnect or restart.", "Направление задано · {angle}°. Действует до отключения шлема или перезапуска."],
  headingFailed: ["No stable headset pose. Hold it level and try again. Direction unchanged.", "Не удалось определить направление. Держите шлем ровно и повторите. Направление не изменилось."],
  tilt: ["Palm tilt (desk camera)", "Наклон кисти (камера на столе)"],
  mirror: ["Mirror camera view", "Отразить видео с камеры"],
  sourceMirrored: ["Camera feed is mirrored", "Камера уже зеркалит видео"],
  sourceMirrorHint: ["Enable if moving right looks like moving left in Back view. Recalibrate after changing this setting.", "Включите, если в ракурсе «Сзади» движение вправо идёт влево. Затем повторите калибровку."],
  swappedHint: ["Swap hands is on. Raise your right hand and check its color against the Right hand indicator. Change this in Controls.", "Включён обмен рук. Поднимите правую руку и сверьте её цвет с индикатором «Правая рука». Переключатель находится в «Управлении»."],
  invertDepth: ["Invert depth", "Инвертировать глубину"],
  invertWrist: ["Reverse wrist tilt and turn", "Обратить наклон и поворот кисти"],
  wristHelp: ["Reverse forward/back tilt and left/right turns for both wrists without moving the palm centers. Turn off for the directions used in 1.6.1.", "Меняет наклон вперёд и назад и поворот влево и вправо для обеих кистей. Центры ладоней остаются на месте. Выключите, чтобы вернуть направления из 1.6.1."],
  clipWristHelp: ["Reverse wrist tilt and turn for this video only.", "Меняет направление наклона и поворота кистей только для этой записи."],
  depthHelp: ["Reverse reach in both VR view and SteamVR. Keeps the calibrated center.", "Меняет направление движения в глубину и в предпросмотре, и в SteamVR. Центр сохраняется."],
  clipDepthHelp: ["Reverse reach only for this video.", "Меняет направление движения в глубину только для этой записи."],
  invertedHint: ["Depth is reversed in VR view and SteamVR. Your calibration is unchanged.", "Глубина в предпросмотре и SteamVR инвертирована. Калибровка сохранена."],
  deskHint: ["In Mirror view, moving toward the lens brings your hand closer on screen. In SteamVR it moves forward.", "В ракурсе «Зеркало» рука приближается к зрителю, когда вы тянетесь к камере. В SteamVR она движется вперёд."],
  mountedHint: ["Camera on the headset facing forward. Reach away from the lens to move forward.", "Камера на шлеме смотрит вперёд. Рука движется вперёд, когда удаляется от объектива."],
  deskSetup: ["Desk defaults", "Настроить для стола"],
  deskSetupInfo: ["HANDS, Auto, mirrored preview. Reset calibration, input mirroring, depth inversion, tilt, palm rotation and hand swap. Keep the lens.", "HANDS, Авто, зеркальный предпросмотр. Сбрасывает калибровку, отражение входного видео, инверсию глубины, наклон, поворот и обмен рук. Сохраняет объектив."],
  resetCenter: ["Reset center", "Сбросить центр"],
  rollHint: ["HANDS only. Adjust if an upright hand still appears sideways in a game.", "Для HANDS. Если в игре вертикальная ладонь лежит боком, скорректируйте её поворот."],
  rollLeft: ["Left palm roll", "Поворот левой кисти"],
  rollRight: ["Right palm roll", "Поворот правой кисти"],
  resetRollLeft: ["Reset left palm roll", "Сбросить поворот левой кисти"],
  resetRollRight: ["Reset right palm roll", "Сбросить поворот правой кисти"],
  flip: ["Rotate palms 180°", "Разворот ладоней на 180°"],
  swap: ["Swap hands", "Поменять руки"],
  headsetCam: ["Headset camera", "Камера на шлеме"],
  gestures: ["Trigger, grip and button gestures", "Жесты триггера, хвата и кнопок"],
  movement: ["Movement and turning", "Ходьба и повороты"],
  movementInput: ["Movement input", "Управление движением"],
  gesture: ["Gestures", "Жесты"],
  keyboard: ["Keyboard", "Клавиатура"],
  off: ["Off", "Выкл."],
  axis: ["Forward motion · left hand", "Движение вперёд · левая рука"],
  xy: ["Up / down (2D)", "Вверх / вниз (2D)"],
  xz: ["Forward / back (3D)", "Вперёд / назад (3D)"],
  sensitivity: ["Stick sensitivity", "Чувствительность стика"],
  sprint: ["Auto-sprint when moving forward", "Автобег при движении вперёд"],
  pinch: ["Pinch your thumb and middle finger.", "Соедините большой и средний пальцы."],
  moveHelp: ["Move your left hand to walk. Move your right hand sideways to turn.", "Сдвигайте левую руку для ходьбы. Двигайте правую в стороны для поворота."],
  layout: ["Movement keys · left stick", "Клавиши ходьбы · левый стик"],
  arrows: ["Arrows + Q/E", "Стрелки + Q/E"],
  shift: ["Hold Shift to sprint", "Удерживайте Shift для бега"],
  globalHelp: ["Works in full-screen VR games. Gamepads are supported too.", "Работает в полноэкранных VR-играх. Можно подключить геймпад."],
  network: ["OSC and VMT settings", "Настройки OSC и VMT"],
  ip: ["VMT address", "Адрес VMT"],
  port: ["Port", "Порт"],
  apply: ["Apply", "Применить"],
  reset: ["Reset settings", "Сбросить настройки"],
  licenses: ["Licenses", "Лицензии"],
  licenseError: ["Could not open the licenses folder.", "Не удалось открыть папку лицензий."],
  shortcuts: ["Gestures and shortcuts", "Жесты и горячие клавиши"],
  handsHelp: ["Five fingers move independently. Make a fist for Grip. Bend your index finger or pinch it against your thumb for Trigger.", "Все пять пальцев двигаются независимо. Кулак включает Grip. Для Trigger согните указательный палец или соедините его с большим."],
  wandHelp: ["Make a fist for Grip. Pinch your thumb and index finger for Trigger, ring finger for A, or middle finger for B when gesture movement is off.", "Кулак включает Grip. Соедините большой палец с указательным для Trigger, с безымянным для A или со средним для B, если ходьба жестами отключена."],
  systemHelp: ["Pinch your thumb and little finger for about 0.6 seconds to open the SteamVR menu.", "Соедините большой палец с мизинцем примерно на 0,6 секунды, чтобы открыть меню SteamVR."],
  keyCenter: ["Center hands", "Центр рук"],
  keyRelease: ["Release grips held out of view", "Отпустить предметы в руках вне кадра"],
  keyMode: ["Toggle controller mode", "Смена режима управления"],
  keyMove: ["Toggle movement", "Вкл. и выкл. ходьбы"],
  keyLens: ["Stabilization and lens (when WASD is off)", "Стабилизация и объектив (когда WASD выключен)"],
  keyFlip: ["Rotate palms and mirror video", "Разворот ладоней и отражение видео"],
  keyCamera: ["Reference space and camera position", "Привязка и положение камеры"],
  keyTilt: ["Adjust palm tilt (desk camera)", "Наклон кисти для настольной камеры"],
  keySwitch: ["Switch cameras", "Переключение камер"],
  settingsFile: ["Preferences · {path}", "Файл настроек · {path}"],
  saveError: ["Could not save your settings.", "Не удалось сохранить настройки в файл."],
  kbDisabled: ["Keyboard control is off", "Управление с клавиатуры выключено"],
  kbReady: ["Keyboard ready in all games", "Клавиатура работает во всех играх"],
  kbPadReady: ["Keyboard and gamepad ready", "Клавиатура и геймпад готовы"],
  kbLoading: ["Starting global keyboard input…", "Подключение глобального ввода…"],
  camStarting: ["Starting camera…", "Запуск камеры…"],
  camSwitch: ["Switching cameras…", "Переключение камеры…"],
  camNotFound: ["No cameras found", "Камеры не найдены"],
  camConnect: ["Connect a camera and start tracking.", "Подключите камеру и запустите трекинг."],
  camSelectOther: ["Choose a camera", "Выберите камеру"],
  camMissing: ["Saved camera unavailable. Reconnect it or choose another camera.", "Сохранённая камера недоступна. Подключите её или выберите другую."],
  camCount: ["Cameras · {count}  ·  Switch with N or 0–5", "Камер · {count}  ·  Переключение N или 0–5"],
  camDisconnected: ["Camera disconnected. Reconnect and restart tracking.", "Камера отключена. Подключите её и запустите трекинг снова."],
  camTimeout: ["No camera signal.", "Нет сигнала от камеры."],
  camPaused: ["No new frames. Check the camera and restart tracking.", "Нет новых кадров. Проверьте камеру и запустите трекинг снова."],
  camDenied: ["Allow camera access and try again.", "Разрешите доступ к камере и повторите попытку."],
  camBusy: ["The camera may be busy. Close other camera apps and try again.", "Камера может быть занята. Закройте другие приложения камеры и повторите попытку."],
  camRefreshFailed: ["Could not refresh cameras. {error}", "Не удалось обновить список камер. {error}"],
  previewOff: ["Tracking is active. Preview is off.", "Трекинг работает. Предпросмотр отключён."],
  stopped: ["Tracking stopped", "Трекинг остановлен"],
  startupError: ["Could not start tracking. {error}", "Не удалось запустить трекинг. {error}"],
  detectError: ["Detection failed. {error} Click “Start tracking” to retry.", "Ошибка распознавания. {error} Нажмите «Запустить трекинг» для повтора."],
  noHands: ["Show your hands to the camera and try again.", "Покажите руки в кадре и повторите калибровку."],
  aiLoading: ["Loading MediaPipe…", "Загрузка MediaPipe…"],
  aiBackend: ["AI · {delegate}", "ИИ · {delegate}"],
  aiWorker: ["AI · {delegate} · Worker", "ИИ · {delegate} · В фоне"],
  fps: ["{fps} FPS · {ms} ms", "{fps} FPS · {ms} мс"],
  idleFps: ["0 FPS", "0 FPS"],
  vmtError: ["VMT · {error}", "VMT · {error}"],
  vmtPortBusy: ["Response port in use", "Порт ответа занят"],
  vmtOnline: ["VMT online · {version}", "VMT в сети · {version}"],
  vmtWaiting: ["Waiting for VMT", "Ожидание VMT"],
  driverReady: ["VMT driver ready", "Драйвер VMT готов"],
  driverSetup: ["Set up VMT driver", "Настройте VMT"],
  vmtCheckingError: ["Could not check VMT. {error}", "Не удалось проверить VMT. {error}"],
  vmtEnableError: ["Could not enable VMT. {error}", "Не удалось включить VMT. {error}"],
  vmtDownloading: ["Downloading the VMT v0.15 installer…", "Скачивание установщика VMT v0.15…"],
  vmtProgress: ["Downloading VMT v0.15 · {percent}%", "Скачивание VMT v0.15 · {percent}%"],
  vmtLaunched: ["Finish installing VMT, restart SteamVR and click “Check again”.", "Завершите установку VMT, перезапустите SteamVR и нажмите «Проверить»."],
  vmtInstallError: ["Could not download or start the VMT installer. {error}", "Не удалось скачать или запустить установщик VMT. {error}"],
  vmtNotFound: ["The VMT v0.15 driver is missing from SteamVR.", "Драйвер VMT v0.15 не установлен в SteamVR."],
  steamNotFound: ["Steam was not found on this computer.", "Steam не найден на этом компьютере."],
  steamVrNotFound: ["Install SteamVR in Steam and launch it once.", "Установите SteamVR в Steam и запустите его хотя бы раз."],
  safeMode: ["SteamVR is in Safe Mode. Check its settings and restart SteamVR.", "В SteamVR включён безопасный режим. Проверьте настройки и перезапустите SteamVR."],
  vmtDisabled: ["SteamVR has disabled or blocked the VMT driver.", "В SteamVR драйвер VMT отключён или заблокирован."],
  side: ["SIDE", "БОКОМ"],
  walk: ["WALK", "ХОДЬБА"],
  turn: ["TURN", "ПОВОРОТ"],
  run: ["SPRINT", "БЕГ"],
  left: ["Left", "Левая"],
  right: ["Right", "Правая"],
  kb: ["KB", "КЛАВ."],
  pad: ["PAD", "ПАД"],
  noResult: ["MediaPipe returned no result.", "Нет результата MediaPipe."],
  busy: ["The previous frame is still processing.", "Предыдущий кадр ещё обрабатывается"],
  timeout: ["MediaPipe is not responding.", "MediaPipe не отвечает"],
  detectorStartup: ["Could not start MediaPipe.", "Ошибка запуска MediaPipe"],
  readError: ["Could not read MediaPipe results.", "Не удалось прочитать результат MediaPipe"],
  detectStopped: ["Detection stopped.", "Распознавание остановлено"],
  vrsettingsMissing: ["Launch SteamVR at least once to create steamvr.vrsettings.", "Файл steamvr.vrsettings не найден (запустите SteamVR хотя бы раз)."],
  vrsettingsInvalid: ["Unknown SteamVR settings format. The file was left unchanged.", "Неизвестный формат настроек SteamVR. Файл не изменён."],
  vrsettingsChanged: ["SteamVR changed its settings. Try enabling VMT again.", "SteamVR изменил настройки. Повторите включение VMT."],
};

export function preferredLanguage(saved, installer, system) {
  for (const locale of [saved, installer, system]) {
    const tag = String(locale || '').toLowerCase().split(/[-_]/)[0];
    if (tag === 'ru' || tag === 'en') return tag;
  }
  return 'en';
}

export function translate(language, key, values = {}) {
  const text = messages[key]?.[language === 'ru' ? 1 : 0];
  if (typeof text !== 'string') throw new Error('Unknown translation key ' + key);
  return text.replace(/\{(\w+)\}/g, (_, field) => {
    if (field === 'error') return errorText(language, values.error);
    return String(values[field] ?? '');
  }).trimEnd();
}

// Keep unknown device or OS diagnostics intact. Our own errors may originate in
// the worker or main process, which do not know the active renderer language.
const knownErrors = new Map([
  ['NotAllowedError', 'camDenied'], ['NotFoundError', 'camConnect'],
  ['OverconstrainedError', 'camConnect'], ['NotReadableError', 'camBusy'],
]);
for (const key of ['noResult', 'camConnect', 'camMissing', 'camTimeout', 'camDisconnected', 'busy',
  'timeout', 'detectorStartup', 'readError', 'detectStopped', 'vrsettingsMissing',
  'vrsettingsInvalid', 'vrsettingsChanged']) {
  knownErrors.set(key, key);
  knownErrors.set(messages[key][1], key);
}

export function errorText(language, value) {
  const reason = String(value?.message ?? value ?? '');
  const key = knownErrors.get(value?.name) || knownErrors.get(reason);
  if (key) return translate(language, key);
  if (language === 'en') {
    return reason.replace(/^Ошибка VMT \(код (.+)\)$/, 'VMT error (code $1)')
      .replace(/^Не удалось проверить VMT\. /, '')
      .replace(/^Не удалось включить VMT\. /, '');
  }
  return reason.replace(/^Не удалось (?:включить|проверить) VMT\. /, '');
}

export function setupKey(setup) {
  if (setup.steamFound === false) return 'steamNotFound';
  if (setup.steamVrFound === false) return 'steamVrNotFound';
  if (setup.vmtInstalled === false) return 'vmtNotFound';
  if (setup.safeModeEnabled) return 'safeMode';
  if (setup.blockedBySafeMode || setup.vmtEnabled === false) return 'vmtDisabled';
  return setup.ready ? 'driverReady' : 'vmtCheckingError';
}

export function createLocalizer(document, language) {
  const data = new WeakMap();
  const t = (key, values) => translate(language(), key, values);
  function write(element, key, values) {
    element.dataset.i18n = key;
    data.set(element, values);
    element.textContent = t(key, values);
  }
  function apply() {
    document.documentElement.lang = language();
    for (const el of document.querySelectorAll('[data-i18n]')) {
      el.textContent = t(el.dataset.i18n, data.get(el));
    }
    for (const el of document.querySelectorAll('[data-i18n-title]')) {
      el.title = t(el.dataset.i18nTitle);
      if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.title);
    }
    for (const el of document.querySelectorAll('[data-i18n-placeholder]')) {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    }
  }
  return { t, write, apply };
}
