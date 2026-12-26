/**
 * Every gameplay number in Cold Range lives here.
 * Units are SI unless noted (metres, seconds, newtons, watts). Aim units are millimetres at the 50 m target.
 */
export const T = {
  sim: {
    dt: 1 / 60, // fixed simulation step
    maxStepsPerFrame: 6, // drop time instead of spiralling when a frame is very slow
  },

  race: {
    laps: 3, // sprint laps
    field: 30, // starters including the player
    interval: 10, // seconds between interval starts
    playerBib: 14, // default player start number: enough rivals ahead to chase, enough behind to fear
    checkpointsPerLap: 6, // split times per lap
    coastDecel: 1.3, // m/s² slow-down after the finish line
    passGap: 1.2, // m one athlete must be clear of another before it counts as a pass
    finishLinger: 9, // s an athlete stays visible after finishing
  },

  course: {
    length: 750, // m per lap
    halfWidth: 3.7, // m from centre line to track edge in the forest
    stadiumHalfWidth: 7.4, // m from centre line to edge in the stadium
    stadiumBefore: 128, // m before the line where the stadium begins
    stadiumAfter: 52, // m after the line where the stadium ends
    widthBlend: 22, // m over which the track widens
    rangeEntry: 112, // m before the line where athletes peel off to the range
    firstMat: 100, // m before the line of lane 1
    laneSpacing: 2.6, // m between shooting lanes
    lanes: 16, // number of lanes
    corridorD: -6, // lateral position of the lane behind the mats (left is negative)
    matD: -9, // lateral position of the shooting mats
    targetD: -59, // lateral position of the targets: 50 m from the mats
    penaltyEntry: 46, // m before the line where the penalty loop starts
    penaltyLength: 75, // m per penalty loop
    penaltyStraight: 16, // m of straight on each side of the penalty oval
    penaltyD: 6.5, // lateral offset of the loop entry
    penaltyHalfWidth: 2.2, // m half width of the penalty loop
  },

  ski: {
    mass: 78, // kg, skier and rifle
    gravity: 9.81, // m/s²
    friction: 0.03, // snow friction coefficient
    airDensity: 1.25, // kg/m³, cold air
    dragArea: 0.5, // m² upright
    tuckDragArea: 0.23, // m² in a tuck
    maxForce: 185, // N, caps propulsion at low speed
    minPowerSpeed: 1, // m/s used to avoid dividing by zero speed
    power: [125, 280, 345, 435], // W for Recover, Cruise, Push, Attack
    attackNoReserve: 356, // W for Attack when the sprint reserve is empty
    fadeSpeed: [9, 12.5], // m/s range where skating stops adding speed
    brakeForce: 210, // N from a snowplough
    powderForce: 95, // N extra drag in loose snow outside the track
    technique: { offset: 1.12, oneSkate: 1, twoSkate: 1.02, tuck: 0 }, // power multiplier per technique
    offsetSlope: 0.045, // slope above which offset skating is used
    twoSkateSpeed: 6.6, // m/s above which two-skate is used
    tuckSlope: -0.035, // slope below which athletes stop skating unless attacking
    period: { offset: 1.0, oneSkate: 0.92, twoSkate: 1.12, tuck: 1.2 }, // s between pushes
    steerSpeed: 2.8, // m/s lateral speed at full steer
    steerResponse: 17, // 1/s how quickly lateral speed follows the stick
    bodyLength: 2.5, // m minimum gap nose to tail
    bodyWidth: 1.05, // m minimum gap side to side
  },

  rhythm: {
    bonus: 0.06, // maximum efficiency gain
    window: 0.2, // s either side of the beat that still counts
    perfect: 0.085, // s either side of the beat for full score
    gain: 0.4, // how much one push changes rhythm quality
    missDecay: 0.72, // quality multiplier when a beat is skipped
    assistQuality: 0.62, // quality given by the auto-rhythm assist: good, but beatable
  },

  corner: {
    grip: 6.6, // m/s² sideways acceleration the skis can hold
    driftGain: 0.9, // sideways slide produced by each m/s² over the limit
    driftDecay: 3, // 1/s how fast a slide stops when grip returns
    scrub: 0.28, // forward m/s² lost for each m/s² over the limit
    slipRate: 3.4, // how quickly being over the limit turns into a crash
    slipRecover: 1.2, // 1/s balance regained when inside the limit
    crashEdge: 1.9, // m beyond the edge where a sliding skier falls
    crashTime: 2.9, // s lost lying down and getting up
    crashExit: 3, // m/s when back on the skis
    crashSlide: 5, // m/s² deceleration while sliding on the snow
    safeDecel: 1.5, // m/s² assumed when computing safe approach speeds
  },

  draft: {
    min: 0.5, // m behind the leader's tails where shelter starts
    max: 3, // m behind the leader's tails where full shelter ends
    fade: 3, // m over which shelter disappears
    width: 1.1, // m sideways offset where shelter disappears
    cut: 0.25, // maximum share of air drag removed
  },

  energy: {
    drain: [-0.03, 0.17, 0.31, 0.46], // stamina % per second for each effort
    noReserveDrain: 0.12, // extra stamina % per second when attacking on an empty reserve
    climbDrain: 1.2, // extra drain multiplier per unit of slope
    reserveUse: 6.5, // sprint reserve % per second while attacking
    reserveRefill: [5, 2.4, 0.3, 0], // sprint reserve % per second for each effort
    collapseAt: 14, // stamina % where the collapse begins
    collapsePower: 0.6, // power multiplier with zero stamina
  },

  pulse: {
    min: 60, // bpm floor
    max: 195, // bpm ceiling
    start: 96, // bpm at the start gate
    target: [112, 146, 167, 187], // bpm target per effort
    slope: 90, // bpm added per unit of uphill slope
    fatigue: 9, // bpm added with empty stamina
    tuck: -10, // bpm change while tucking
    range: [102, 110], // bpm target while shooting prone, standing
    tauUp: 5.2, // s time constant rising (about 12 s for 90%)
    tauDown: 8.8, // s time constant falling (about 20 s for 90%)
  },

  attr: {
    base: 75, // attribute value that means "no change"
    power: 0.0026, // power change per flat or climbing point
    endurance: 0.008, // stamina drain change per endurance point
    sprint: 0.008, // reserve use change per sprint point
    recovery: 0.006, // pulse fall change per recovery point
    descend: 0.004, // grip change per descending point
    shoot: 0.011, // sway change per prone or standing point
    speed: 0.006, // handling time change per shooting speed point
    composure: 0.009, // pressure sway change per composure point
  },

  shoot: {
    distance: 50, // m
    spacing: 265, // mm between target centres
    radius: [22.5, 57.5], // mm hit radius prone, standing
    discRadius: 57.5, // mm radius of the visible black disc
    setup: [2.9, 2.2], // s to get into position prone, standing
    pack: [2.2, 1.5], // s to leave the mat
    approachDecel: 2.3, // m/s² braking into the lane
    leaveSpeed: 3, // m/s when stepping off the mat
    sightLead: 1.1, // s before the first shot when the sight is already live and can be aimed
    bolt: 1.0, // s to cycle the bolt
    clickBuffer: 0.2, // s before the bolt is ready when a click is remembered instead of lost
    drift: [8.5, 22], // mm slow drift amplitude prone, standing
    breath: [10, 18], // mm breathing amplitude
    heart: [13, 31], // mm heartbeat kick amplitude
    driftHz: [0.21, 0.37, 0.59], // Hz of the three drift waves
    breathHz: [0.26, 0.62], // Hz of breathing at low and high pulse
    heartRise: 0.11, // s a heartbeat kick takes to build, so the eye can follow it
    heartDecay: 9, // 1/s how fast a heartbeat kick settles
    pulseLow: 90, // bpm where sway is lowest
    pulseSpan: 100, // bpm from lowest to highest sway
    pulseBase: 0.5, // sway multiplier at low pulse
    pulseGain: 2.5, // extra sway multiplier at high pulse
    pulseCurve: 1.25, // curve of the pulse effect
    fatigue: 0.35, // extra sway with empty stamina
    windSway: 0.03, // extra sway per m/s of wind
    holdSteady: 0.5, // sway multiplier while holding breath
    holdTime: 3, // s of useful hold
    holdPenalty: 0.55, // sway added per second beyond the limit
    holdPenaltyMax: 1.9, // worst sway multiplier from holding too long
    holdRecover: 0.8, // s of hold regained per second of breathing
    holdBlend: 6, // 1/s how quickly a hold takes effect
    armsAfter: 24, // s on the mat before the arms tire
    armsRate: 0.022, // sway added per second after that
    armsMax: 0.8, // most sway tired arms can add
    rhythmMin: 1.4, // s shortest interval that counts as rhythm
    rhythmMax: 4.5, // s longest interval that counts as rhythm
    rhythmTolerance: 0.7, // s allowed difference between intervals
    rhythmBonus: 0.12, // sway removed by a steady rhythm
    dispersion: 1.3, // mm standard deviation of rifle and ammunition
    windDrift: 5, // mm of bullet drift per m/s of cross wind
    click: 5, // mm moved by one sight click
    maxClicks: 8, // clicks available each way
    recoil: [26, 40], // mm muzzle jump prone, standing
    recoilDecay: 6, // 1/s recoil settling
    aimLimitX: 760, // mm furthest sideways aim
    aimLimitY: 260, // mm furthest vertical aim
    startAim: [-650, 90], // mm where the sight first settles
    pressure: 0.28, // extra sway on the last stage for an athlete with no composure
  },

  wind: {
    base: 2.2, // m/s largest typical steady cross wind
    gust: 1.4, // m/s size of gusts
    tau: 14, // s how slowly gusts change
    max: 5.5, // m/s limit
  },

  camera: { /** picture shift above the standings, share of half the height */ lift: 0.17,
    slow: 4, // m/s where the feeling of speed starts
    fast: 14, // m/s where it is strongest
    fov: [54, 82], // degrees, slow and fast
    back: [5.5, 4.7], // m behind the skier, slow and fast
    up: [2.3, 1.6], // m above the snow, slow and fast
    tuckDrop: 0.3, // m lower while tucking
    climbClose: 0.5, // m closer on a steep climb, so the effort fills the picture
    climbFov: -4, // degrees narrower on a steep climb
    climbHeave: 0.075, // m the picture sinks with every push uphill
    lookUp: [0.55, 0.95], // m above the snow the chase camera aims at, slow and fast; low keeps the skis clear of the panels
    rumble: 0.016, // m of shake at full speed
    slipShake: 0.09, // m of shake just before the edge is lost
    roll: 0.006, // lean into corners per m/s² of sideways force
    rollMax: 0.085, // rad of lean at most
    follow: 11, // 1/s how tightly the chase camera swings behind the skier
    blur: 0.042, // strength of the speed blur at the picture edge
    streak: 0.03, // s of travel shown as a streak by each snowflake
    sideOut: 6.8, // m between the skier and the side camera
    sideUp: 1.45, // m height of the side camera
  },

  feel: {
    resume: 0.7, // s for time to come back to full speed after a pause
    celebrate: 3.4, // s of celebration before the replay
    replayBefore: 2.6, // s shown before the finish line
    replayAfter: 1.3, // s shown after the finish line
    replayRate: 0.75, // replay speed away from the line
    replaySlow: 0.22, // replay speed at the line
    replaySlowNear: 0.45, // s either side of the line in slow motion
    photoGap: 1, // s difference that counts as a photo finish
    photoFreeze: 0.55, // s the picture stands still in a photo finish
    hushIn: 2.6, // 1/s how fast the world goes quiet before the fifth shot
    missFade: 1.5, // 1/s how fast colour returns after a miss
    cleanFade: 0.55, // 1/s how fast the warm glow fades after clean shooting
  },

  sound: {
    wind: 0.62, // wind level at full speed
    chatter: 0.3, // ski chatter level at full speed
    edge: 0.34, // scraping level just before a fall
    scopeCut: 1100, // Hz of the world heard through the sight
    hushCut: 330, // Hz of the world heard before the fifth shot
    heart: 0.42, // heartbeat level in the sight
    hushHeart: 0.4, // extra heartbeat level before the fifth shot
    crashMuffle: 1.5, // s of ringing silence after a fall
  },

  ai: {
    form: 0.011, // standard deviation of day form, as a share of power
    cornerError: 0.063, // spread of corner speed misjudgement, rolled once per descent
    think: 0.25, // s between decisions
    mean: { easy: 58, normal: 69, hard: 79 }, // average attribute per difficulty
    spread: 6.5, // standard deviation of attributes
    mistake: { easy: 0.12, normal: 0.05, hard: 0.02 }, // chance that a pacing decision is wrong
    rhythm: { easy: 0.45, normal: 0.65, hard: 0.82 }, // rhythm quality
    planSpend: 98, // stamina % the pacing plan spends over the race
    lookAhead: 14, // m used to choose a line
    overtakeRange: 9, // m where a slower skier is noticed
    aimLag: 0.2, // s visual reaction delay on the sight
    aimGain: 2.4, // 1/s how strongly an athlete corrects the sight
    aimSpeed: 330, // mm/s fastest sight movement between targets
    trigger: 0.13, // s from decision to shot
    fireAt: [0.5, 0.52], // share of the hit radius that looks good enough, prone and standing
    fireLimit: 0.92, // nobody shoots when the sight looks clearly off the target
    patience: 0.13, // how much that share grows per second of waiting
    eye: [7.6, 18], // mm error in reading the sight, prone and standing, before pulse makes it worse
    eyeTau: 0.6, // s how long a reading error lasts
    minAim: 0.55, // s of steady looking before any shot
    windError: 1.1, // clicks of wind misjudgement for a poor shot
    strongWind: 3.2, // m/s above which shooters wait longer
  },
} as const;

export type Difficulty = 'easy' | 'normal' | 'hard';
export const EFFORT_NAMES = ['Recover', 'Cruise', 'Push', 'Attack'] as const;
