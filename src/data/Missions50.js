export const STORY_ACTS = [
  {
    act: 1,
    title: 'Act I · Neon Boardwalk',
    region: 'OCEAN DRIVE & BEACH',
    summary: 'Street hustles, pier pickups, beachfront races, Club Vice security & diner runs.',
  },
  {
    act: 2,
    title: 'Act II · Concrete & Neon',
    region: 'DOWNTOWN VICE & LAUNDROMAT',
    summary: 'Laundromat money-laundering runs, live billboard hacks, movie premiere & highway escapes.',
  },
  {
    act: 3,
    title: 'Act III · Tide & Contraband',
    region: 'VICE HARBOR & MARINA',
    summary: 'Yacht infiltrations, dockside shootouts, smuggling runs & VCPD harbor ambushes.',
  },
  {
    act: 4,
    title: 'Act IV · Mount Leonida Run',
    region: 'MOUNT LEONIDA',
    summary: 'Mountain switchback chases, ridge convoy strikes, highland airstrip assaults & farewell.',
  },
  {
    act: 5,
    title: 'Act V · Grand Union Heist',
    region: 'STARLIGHT HILLS & NATIONAL BANK',
    summary: 'Starlight Hills estate infiltrations, multi-stage National Bank Vault Heist & 3-Ending finale.',
  },
];

const RAW_MISSIONS_50 = [
  // ACT I (1–10): OCEAN DRIVE & BEACH
  {
    id: 1, act: 1, code: 'M01', title: 'Sunset Pier Ledger',
    region: 'OCEAN DRIVE', type: 'waypoint', reward: 500, wantedLevel: 0, timeLimit: null, parTime: 48,
    weaponUnlock: 'Tactical Pistol',
    summary: 'Drive north along Ocean Drive to Vice Harbor Pier 2 and recover the encrypted ledger.',
    objectives: [
      { type: 'waypoint', label: 'GO TO VICE HARBOR PIER 2', x: 56, z: -195, radius: 7.0 },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: "Marcus, the ledger's waiting at Pier 2. Grab the supercar and move before sunset clears." },
      { speaker: 'MARCUS', text: 'Copy that. Heading north up Ocean Drive now.' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Ledger secured. Unlocking 9mm Tactical Pistol in the trunk.' },
    ],
  },
  {
    id: 2, act: 1, code: 'M02', title: 'Midnight Express',
    region: 'OCEAN DRIVE', type: 'race', reward: 900, wantedLevel: 0, timeLimit: 75, parTime: 42,
    summary: 'Beat the 75s clock through Ocean Drive to deliver the ledger at Downtown Plaza fountain.',
    objectives: [
      { type: 'waypoint', label: 'HIT BOARDWALK CHECKPOINT', x: 24, z: -65, radius: 7.0 },
      { type: 'waypoint', label: 'REACH DOWNTOWN FOUNTAIN', x: -170, z: 0, radius: 7.0 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: "We've got 75 seconds before the Plaza buyers walk! Floor it!" },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Right on time. The Plaza syndicates owe us big.' },
    ],
  },
  {
    id: 3, act: 1, code: 'M03', title: 'Club Vice Bouncer',
    region: 'OCEAN DRIVE', type: 'combat', reward: 1100, wantedLevel: 1, timeLimit: null, parTime: 55,
    summary: 'Clear out rival enforcers shaking down Club Vice on Ocean Drive.',
    objectives: [
      { type: 'waypoint', label: 'HEAD TO CLUB VICE ENTRANCE', x: -14, z: 24, radius: 7.0 },
      { type: 'combat', label: 'ELIMINATE RIVAL ENFORCERS', x: -14, z: 24, count: 3 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: "Some out-of-town muscle is blocking Club Vice's doors. Time to clear the strip." },
    ],
    outroDialogue: [
      { speaker: 'RAFAEL', text: 'Club Vice owes you a favor — and a stack of unmarked twenties.' },
    ],
  },
  {
    id: 4, act: 1, code: 'M04', title: 'Ocean Diner Rush',
    region: 'OCEAN DRIVE', type: 'race', reward: 1200, wantedLevel: 0, timeLimit: 65, parTime: 38,
    summary: 'Run hot courier packages between Ocean Diner and the South Beach Lifeguard Promenade.',
    objectives: [
      { type: 'waypoint', label: 'PICK UP PACKAGE AT DINER', x: -18, z: -48, radius: 6.5 },
      { type: 'waypoint', label: 'DELIVER TO SOUTH BEACH TOWER', x: 34, z: 115, radius: 7.0 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'Package is warm behind the Ocean Diner counter. Get it south fast.' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Clean handoff. Not a scratch on the paint.' },
    ],
  },
  {
    id: 5, act: 1, code: 'M05', title: 'Boardwalk Drift Cup',
    region: 'OCEAN DRIVE', type: 'race', reward: 1400, wantedLevel: 0, timeLimit: 80, parTime: 46,
    summary: 'Win the underground 4-checkpoint Ocean Drive beachfront time trial.',
    objectives: [
      { type: 'waypoint', label: 'CHECKPOINT 1 · NORTH PALMS', x: 10, z: -115, radius: 8.0 },
      { type: 'waypoint', label: 'CHECKPOINT 2 · HOTEL ROW', x: 8, z: 0, radius: 8.0 },
      { type: 'waypoint', label: 'CHECKPOINT 3 · SOUTH COVE', x: 12, z: 120, radius: 8.0 },
      { type: 'waypoint', label: 'FINISH LINE · OCEAN PLAZA', x: 24, z: -20, radius: 8.0 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'Four checkpoints up and down Ocean Drive. Beat 80 seconds to claim the pot!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Fastest slip on the strip. Easy money.' },
    ],
  },
  {
    id: 6, act: 1, code: 'M06', title: 'Hotwire at Starfish Hotel',
    region: 'OCEAN DRIVE', type: 'hijack', reward: 1500, wantedLevel: 2, timeLimit: null, parTime: 60,
    summary: 'Steal a syndicate courier coupe behind Starfish Hotel and stash it at the alley drop.',
    objectives: [
      { type: 'hijack', label: 'STEAL SYNDICATE COUPE', x: -28, z: 72, radius: 6.5 },
      { type: 'waypoint', label: 'DELIVER TO NORTH ALLEY', x: -45, z: -108, radius: 7.5 },
    ],
    introDialogue: [
      { speaker: 'DEX', text: 'A dirty cartel coupe is idling behind Starfish Hotel. Boost it and bring it north.' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Plates swapped. Syndicate never saw it coming.' },
    ],
  },
  {
    id: 7, act: 1, code: 'M07', title: 'Lifeguard Tower Recon',
    region: 'OCEAN DRIVE', type: 'phone', reward: 1300, wantedLevel: 0, timeLimit: null, parTime: 45,
    summary: 'Check the beach promenade tower, then call Rafael on your phone ([P]) to confirm the drop.',
    objectives: [
      { type: 'waypoint', label: 'INSPECT CENTRAL BEACH TOWER', x: 34, z: 18, radius: 7.0 },
      { type: 'phone', label: 'CALL RAFAEL ON PHONE [P]', contactId: 'rafael' },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'Sweep the shoreline by the lifeguard tower and call me back on your secure line [P].' },
    ],
    outroDialogue: [
      { speaker: 'RAFAEL', text: 'Signal verified. Next phase is green.' },
    ],
  },
  {
    id: 8, act: 1, code: 'M08', title: 'Tequila Bar Ambush',
    region: 'OCEAN DRIVE', type: 'combat', reward: 1650, wantedLevel: 2, timeLimit: null, parTime: 60,
    weaponUnlock: 'Carbine Rifle',
    summary: 'Defend the Ocean Drive patio against four armed cartel hitmen.',
    objectives: [
      { type: 'combat', label: 'NEUTRALIZE PATIO HITMEN', x: -16, z: -18, count: 4 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Four shooters just rolled up outside the cafe! Stay sharp!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Picked up a Carbine Rifle off their lieutenant. Nice upgrade.' },
    ],
  },
  {
    id: 9, act: 1, code: 'M09', title: 'Heat on Ocean Drive',
    region: 'OCEAN DRIVE', type: 'escape', reward: 1800, wantedLevel: 3, timeLimit: null, parTime: 75,
    summary: 'Shake a 3-Star VCPD ambush and park safely inside the Downtown Parking Garage.',
    objectives: [
      { type: 'escape', label: 'LOSE 3-STAR VCPD HEAT' },
      { type: 'waypoint', label: 'PARK AT DOWNTOWN GARAGE', x: -112, z: -96, radius: 7.5 },
    ],
    introDialogue: [
      { speaker: 'DISPATCH', text: 'All VCPD units, suspect in high-performance coupe on Ocean Drive! Intercept!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Cruisers lost us in the side streets. Time to hit Downtown.' },
    ],
  },
  {
    id: 10, act: 1, code: 'M10', title: 'Act I Finale: Duo Heist Switch',
    region: 'OCEAN DRIVE', type: 'waypoint', reward: 2500, wantedLevel: 2, timeLimit: null, parTime: 70,
    summary: 'Crack the Plaza vault as Marcus, switch [Tab] to Lucia, and extract back to Ocean Drive.',
    objectives: [
      { type: 'waypoint', label: 'BREACH PLAZA VAULT (MARCUS)', x: -182, z: 15.5, radius: 6.5, requireChar: 'male' },
      { type: 'switch', label: 'PRESS [TAB] TO SWITCH TO LUCIA', targetChar: 'female' },
      { type: 'waypoint', label: 'EXTRACT TO OCEAN DRIVE', x: 4, z: -32, radius: 7.5 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: "I'll breach the vault. Lucia, be ready on [Tab] for the getaway!" },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Act I complete! Vice City knows our names now.' },
    ],
  },

  // ACT II (11–20): DOWNTOWN VICE & LAUNDROMAT / MOVIE PREMIERE
  {
    id: 11, act: 2, code: 'M11', title: 'Clean Cycles',
    region: 'DOWNTOWN VICE', type: 'waypoint', reward: 2000, wantedLevel: 0, timeLimit: null, parTime: 48,
    summary: 'Deliver marked cash bags from Ocean Drive to the Downtown Laundromat backroom.',
    objectives: [
      { type: 'waypoint', label: 'DELIVER CASH TO LAUNDROMAT', x: -138, z: 58, radius: 6.5 },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'Take the dirty bills to the Downtown Laundromat. Spin cycle starts at midnight.' },
    ],
    outroDialogue: [
      { speaker: 'RAFAEL', text: 'Crisp, clean, and untraceable.' },
    ],
  },
  {
    id: 12, act: 2, code: 'M12', title: 'Neon Billboard Hack',
    region: 'DOWNTOWN VICE', type: 'waypoint', reward: 2200, wantedLevel: 1, timeLimit: 70, parTime: 42,
    summary: 'Reach two Downtown billboard relay boxes within 70 seconds to hijack the city screens.',
    objectives: [
      { type: 'waypoint', label: 'HACK PLAZA BILLBOARD RELAY', x: -158, z: -42, radius: 6.5 },
      { type: 'waypoint', label: 'HACK SKYLINE RELAY TOWER', x: -206, z: 48, radius: 6.5 },
    ],
    introDialogue: [
      { speaker: 'DEX', text: 'Plug my spoof chip into both billboard junction boxes before the firewall cycles!' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Every screen in Downtown just flashed our signature. Legendary!' },
    ],
  },
  {
    id: 13, act: 2, code: 'M13', title: 'Corporate Shakedown',
    region: 'DOWNTOWN VICE', type: 'combat', reward: 2400, wantedLevel: 2, timeLimit: null, parTime: 65,
    weaponUnlock: 'Tactical Shotgun',
    summary: 'Eliminate Apex Holdings security guards protecting the server annex.',
    objectives: [
      { type: 'combat', label: 'DEFEAT APEX SECURITY SQUAD', x: -190, z: -74, count: 4 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Apex Security is guarding the ledger backup. Clear the courtyard.' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Server wiped. Grabbed a Tactical Shotgun from their rack.' },
    ],
  },
  {
    id: 14, act: 2, code: 'M14', title: 'Armored Cash Intercept',
    region: 'DOWNTOWN VICE', type: 'hijack', reward: 2600, wantedLevel: 3, timeLimit: null, parTime: 68,
    summary: 'Hijack a syndicate SUV on Downtown Avenue and bring it back to the Laundromat.',
    objectives: [
      { type: 'hijack', label: 'INTERCEPT BLACK SUV', x: -148, z: -135, radius: 7.0 },
      { type: 'waypoint', label: 'STASH AT LAUNDROMAT GARAGE', x: -138, z: 58, radius: 7.5 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'That black SUV carries two hundred grand in uncut bearer bonds. Take it!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Parked and unloaded. Clean sweep.' },
    ],
  },
  {
    id: 15, act: 2, code: 'M15', title: 'Movie Premiere Red-Carpet',
    region: 'DOWNTOWN VICE', type: 'race', reward: 2800, wantedLevel: 0, timeLimit: 75, parTime: 44,
    cutscene: 'movie_premiere',
    summary: 'Arrive in style across Downtown boulevards to steal the spotlight at the Plaza Movie Premiere.',
    objectives: [
      { type: 'waypoint', label: 'NORTH AVENUE GATE', x: -150, z: -140, radius: 8.0 },
      { type: 'waypoint', label: 'PLAZA RED CARPET', x: -167, z: 0, radius: 8.0 },
      { type: 'waypoint', label: 'VIP VALET DROP', x: -150, z: 136, radius: 8.0 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'The Downtown premiere starts in 75 seconds! Pull up to the velvet ropes!' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Every camera in Vice City locked onto your ride!' },
    ],
  },
  {
    id: 16, act: 2, code: 'M16', title: 'Bribe the Captain',
    region: 'DOWNTOWN VICE', type: 'phone', reward: 2300, wantedLevel: 1, timeLimit: null, parTime: 45,
    summary: 'Meet the informant behind City Hall and dial Dex ([P]) to finalize the VCPD payoff.',
    objectives: [
      { type: 'waypoint', label: 'MEET INFORMANT AT CITY HALL', x: -215, z: -18, radius: 7.0 },
      { type: 'phone', label: 'CALL DEX ON PHONE [P]', contactId: 'dex' },
    ],
    introDialogue: [
      { speaker: 'DEX', text: 'Stand by City Hall and call my burner so I can route the dirty crypto.' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Wire confirmed. Captain is looking the other way.' },
    ],
  },
  {
    id: 17, act: 2, code: 'M17', title: 'Laundromat Siege',
    region: 'DOWNTOWN VICE', type: 'combat', reward: 2800, wantedLevel: 2, timeLimit: null, parTime: 68,
    summary: 'Repel 5 cartel raiders attacking your Downtown Laundromat front.',
    objectives: [
      { type: 'combat', label: 'DEFEND THE LAUNDROMAT', x: -138, z: 58, count: 5 },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'They found our Laundromat! Hold the block and take every last one down!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Street is quiet again. Nobody touches our clean house.' },
    ],
  },
  {
    id: 18, act: 2, code: 'M18', title: 'Skyline Rooftop Courier',
    region: 'DOWNTOWN VICE', type: 'waypoint', reward: 2600, wantedLevel: 1, timeLimit: 60, parTime: 36,
    summary: 'Race to the Downtown Helipad plaza before the chopper lifts off.',
    objectives: [
      { type: 'waypoint', label: 'REACH DOWNTOWN HELIPAD', x: -218, z: 108, radius: 7.0 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Chopper leaves in 60 seconds! Get those drive keys to the pad!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Courier away. Our reach now stretches offshore.' },
    ],
  },
  {
    id: 19, act: 2, code: 'M19', title: 'Highway 95 Escape',
    region: 'DOWNTOWN VICE', type: 'escape', reward: 3000, wantedLevel: 3, timeLimit: null, parTime: 78,
    summary: 'Break through a Downtown VCPD cordon and vanish toward the north highway ramp.',
    objectives: [
      { type: 'escape', label: 'EVADE VCPD PURSUIT' },
      { type: 'waypoint', label: 'REACH NORTH HIGHWAY EXIT', x: -154, z: -210, radius: 8.5 },
    ],
    introDialogue: [
      { speaker: 'DISPATCH', text: 'Suspect leaving Downtown Plaza — deploy spike strips on North Avenue!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Too fast for their cruisers.' },
    ],
  },
  {
    id: 20, act: 2, code: 'M20', title: 'Act II Finale: Blackout Protocol',
    region: 'DOWNTOWN VICE', type: 'combat', reward: 4000, wantedLevel: 3, timeLimit: null, parTime: 90,
    weaponUnlock: 'Carbine Rifle',
    moralChoice: {
      id: 'm20_datacore',
      title: 'Apex Whistleblower Dilemma',
      prompt: 'You captured the Apex Holdings data core along with the innocent analyst’s home address. How do you handle the witness?',
      optionA: {
        label: 'SPARE THE ANALYST & ERASE HIS NAME',
        desc: 'Keep the crew’s code clean. Police heat decays 15% faster & Respect +15.',
      },
      optionB: {
        label: 'BURN THE SERVER & SILENCE ALL WITNESSES',
        desc: 'Leave zero loose ends and seize an extra $2,500 blackmail stash.',
        bonusCredits: 2500,
      },
    },
    summary: 'Destroy the Downtown Data Core guards and decide the fate of the Apex witness.',
    objectives: [
      { type: 'combat', label: 'CLEAR DATA CORE DEFENDERS', x: -176, z: -26, count: 5 },
      { type: 'escape', label: 'LOSE VCPD RESPONSE' },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'Crack the Data Core guards and grab the Vice Harbor manifests!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Manifests secured! Next stop: Vice Harbor!' },
    ],
  },

  // ACT III (21–30): VICE HARBOR & MARINA
  {
    id: 21, act: 3, code: 'M21', title: 'Dockside Rendezvous',
    region: 'VICE HARBOR', type: 'waypoint', reward: 3100, wantedLevel: 0, timeLimit: null, parTime: 52,
    summary: 'Infiltrate Vice Harbor Pier 4 entrance to inspect the incoming smuggling freighter.',
    objectives: [
      { type: 'waypoint', label: 'INFILTRATE PIER 4 QUAY', x: 56, z: -249, radius: 7.5 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'The manifests point straight to Pier 4. Keep your eyes peeled along the marina quay.' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Container #44 is loaded with military hardware.' },
    ],
  },
  {
    id: 22, act: 3, code: 'M22', title: 'Yacht Club Breach',
    region: 'VICE HARBOR', type: 'combat', reward: 3400, wantedLevel: 2, timeLimit: null, parTime: 68,
    summary: 'Fight past mercenaries guarding the billionaire yacht club promenade at Pier 1.',
    objectives: [
      { type: 'combat', label: 'ELIMINATE YACHT CLUB MERCENARIES', x: 42, z: -168, count: 5 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Mercs are sweeping the yacht club promenade. Dropping the hammer!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Yacht safe cracked. Ledger keys retrieved.' },
    ],
  },
  {
    id: 23, act: 3, code: 'M23', title: 'Harbor Run',
    region: 'VICE HARBOR', type: 'race', reward: 3500, wantedLevel: 1, timeLimit: 68, parTime: 40,
    summary: 'Speed smugglers’ crates along the solid Marina boardwalk in under 68 seconds.',
    objectives: [
      { type: 'waypoint', label: 'PIER 1 TURNAROUND', x: 52, z: -168, radius: 7.5 },
      { type: 'waypoint', label: 'PIER 3 WAREHOUSE', x: 52, z: -222, radius: 7.5 },
      { type: 'waypoint', label: 'NORTH HARBOR GATE', x: 34, z: -210, radius: 8.0 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'Coast Guard cutters sweep the bay in 68 seconds — move the crates now!' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Smooth as silk across the docks.' },
    ],
  },
  {
    id: 24, act: 3, code: 'M24', title: 'Hijack the Harbor Rig',
    region: 'VICE HARBOR', type: 'hijack', reward: 3700, wantedLevel: 2, timeLimit: null, parTime: 66,
    summary: 'Commandeer the cartel transport vehicle at Pier 2 Quay and bring it inland.',
    objectives: [
      { type: 'hijack', label: 'COMMANDEER PIER 2 TRANSPORT', x: 56, z: -195, radius: 7.5 },
      { type: 'waypoint', label: 'DELIVER TO INLAND DEPOT', x: -64, z: -165, radius: 8.0 },
    ],
    introDialogue: [
      { speaker: 'DEX', text: 'Grab that cartel rig off Pier 2 Quay before they offload the crates!' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Whole shipment is ours!' },
    ],
  },
  {
    id: 25, act: 3, code: 'M25', title: 'Coastline S.O.S.',
    region: 'VICE HARBOR', type: 'phone', reward: 3200, wantedLevel: 1, timeLimit: null, parTime: 45,
    summary: 'Reach the Marina lighthouse seawall and call Lucia ([P]) to coordinate the harbor trap.',
    objectives: [
      { type: 'waypoint', label: 'REACH HARBOR LIGHTHOUSE SEAWALL', x: 44, z: -236, radius: 7.5 },
      { type: 'phone', label: 'CALL LUCIA ON PHONE [P]', contactId: 'lucia' },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Get to the harbor seawall and ping me on your phone [P] when the convoy enters the channel.' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Trap sprung. Their boats are boxed in.' },
    ],
  },
  {
    id: 26, act: 3, code: 'M26', title: 'Warehouse Crossfire',
    region: 'VICE HARBOR', type: 'combat', reward: 3900, wantedLevel: 3, timeLimit: null, parTime: 72,
    summary: 'Survive a 6-gunman warehouse ambush at the Vice Harbor inland cargo terminal.',
    objectives: [
      { type: 'combat', label: 'CLEAR CARGO TERMINAL', x: 38, z: -206, count: 6 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Walked right into a warehouse crossfire — taking cover and returning fire!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Terminal cleared. VCPD sirens are closing in.' },
    ],
  },
  {
    id: 27, act: 3, code: 'M27', title: 'Harbor Blockade Break',
    region: 'VICE HARBOR', type: 'escape', reward: 4100, wantedLevel: 4, timeLimit: null, parTime: 85,
    summary: 'Break out of a 4-Star Vice Harbor naval & cruiser blockade.',
    objectives: [
      { type: 'escape', label: 'EVADE 4-STAR HARBOR HEAT' },
      { type: 'waypoint', label: 'REACH OCEAN DRIVE SAFEHOUSE', x: 18, z: -88, radius: 8.0 },
    ],
    introDialogue: [
      { speaker: 'DISPATCH', text: '4-Star Harbor Lockdown! Seal Pier 1 through Pier 4 immediately!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'We punched right through their blockade!' },
    ],
  },
  {
    id: 28, act: 3, code: 'M28', title: 'Marina Midnight Circuit',
    region: 'VICE HARBOR', type: 'race', reward: 4200, wantedLevel: 0, timeLimit: 72, parTime: 44,
    summary: 'Burn rubber across the Marina boardwalk and inland expressway in 72 seconds.',
    objectives: [
      { type: 'waypoint', label: 'MARINA ENTRANCE', x: 44, z: -162, radius: 8.0 },
      { type: 'waypoint', label: 'PIER 4 QUAY LOOP', x: 56, z: -249, radius: 8.0 },
      { type: 'waypoint', label: 'WEST EXPRESSWAY', x: -120, z: -152, radius: 8.0 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'High-stakes street sprint from the piers straight to Downtown!' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Pure velocity. Nobody in Vice City can catch you.' },
    ],
  },
  {
    id: 29, act: 3, code: 'M29', title: 'Smuggler Kingpin',
    region: 'VICE HARBOR', type: 'combat', reward: 4600, wantedLevel: 3, timeLimit: null, parTime: 75,
    weaponUnlock: 'Heavy Combat Shotgun',
    summary: 'Take down the Harbor cartel boss and his elite dockside guard on the Pier 2 apron.',
    objectives: [
      { type: 'combat', label: 'ELIMINATE CARTEL BOSS SQUAD', x: 44, z: -195, count: 6 },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'The Smuggler Kingpin is personally inspecting Pier 2 Plaza. End his operation!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Harbor belongs to us now. Mount Leonida coordinates recovered!' },
    ],
  },
  {
    id: 30, act: 3, code: 'M30', title: 'Act III Finale: Tide Turner',
    region: 'VICE HARBOR', type: 'hijack', reward: 5500, wantedLevel: 3, timeLimit: 110, parTime: 65,
    summary: 'Hijack the cartel boss getaway coupe and race northwest into Mount Leonida.',
    objectives: [
      { type: 'hijack', label: 'STEAL KINGPIN COUPE', x: 56, z: -222, radius: 7.5 },
      { type: 'waypoint', label: 'ESCAPE TO MOUNT LEONIDA PASS', x: -395, z: -345, radius: 11.0 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Take his armored coupe and gun it northwest into the Mount Leonida ridge pass!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Act III complete! Welcome to Mount Leonida!' },
    ],
  },

  // ACT IV (31–40): MOUNT LEONIDA
  {
    id: 31, act: 4, code: 'M31', title: 'Leonida Ridge Trailhead',
    region: 'MOUNT LEONIDA', type: 'waypoint', reward: 4800, wantedLevel: 0, timeLimit: null, parTime: 55,
    summary: 'Climb the Mount Leonida switchbacks to scout the cartel mountain relay post.',
    objectives: [
      { type: 'waypoint', label: 'CLIMB MOUNT LEONIDA TRAIL', x: -420, z: -375, radius: 9.0 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Thin air up here on Mount Leonida. Spotting the alpine relay tower now.' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Relay mapped. Time to hit their mountain convoy line.' },
    ],
  },
  {
    id: 32, act: 4, code: 'M32', title: 'Highland Convoy Strike',
    region: 'MOUNT LEONIDA', type: 'hijack', reward: 5200, wantedLevel: 2, timeLimit: null, parTime: 72,
    summary: 'Intercept a cartel mountain convoy vehicle in Mount Leonida and haul it to the Timber Hideout.',
    objectives: [
      { type: 'hijack', label: 'HIJACK MOUNTAIN CONVOY', x: -468, z: -425, radius: 8.5 },
      { type: 'waypoint', label: 'DELIVER TO TIMBER HIDEOUT', x: -530, z: -475, radius: 9.5 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Convoy spotted on the Mount Leonida ridge road! Cut them off and take the lead vehicle!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Weapons crates secured in the highland timber shed.' },
    ],
  },
  {
    id: 33, act: 4, code: 'M33', title: 'Alpine Airstrip Assault',
    region: 'MOUNT LEONIDA', type: 'combat', reward: 5500, wantedLevel: 3, timeLimit: null, parTime: 78,
    weaponUnlock: 'Heavy Sniper',
    summary: 'Storm the Mount Leonida ridge airstrip and neutralize 6 cartel pilots & gunmen.',
    objectives: [
      { type: 'combat', label: 'CLEAR ALPINE AIRSTRIP', x: -580, z: -535, count: 6 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Airstrip is crawling with gunmen. Push down the Mount Leonida runway!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Runway cleared! Scored a Heavy Sniper from their hangar!' },
    ],
  },
  {
    id: 34, act: 4, code: 'M34', title: 'Switchback Summit Rally',
    region: 'MOUNT LEONIDA', type: 'race', reward: 5400, wantedLevel: 0, timeLimit: 95, parTime: 56,
    summary: 'Complete the treacherous 3-checkpoint Mount Leonida off-road time trial.',
    objectives: [
      { type: 'waypoint', label: 'NORTHERN CREST', x: -435, z: -385, radius: 10.0 },
      { type: 'waypoint', label: 'WEST SUMMIT PASS', x: -565, z: -455, radius: 10.0 },
      { type: 'waypoint', label: 'RIDGE VALLEY FINISH', x: -490, z: -545, radius: 10.0 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'Pine gravel and sheer drops all the way across Mount Leonida — keep it on the trail!' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Untouchable off-road control!' },
    ],
  },
  {
    id: 35, act: 4, code: 'M35', title: 'Sniper Overwatch',
    region: 'MOUNT LEONIDA', type: 'combat', reward: 5800, wantedLevel: 2, timeLimit: null, parTime: 75,
    summary: 'Eliminate cartel spotters overlooking the Mount Leonida gorge highway.',
    objectives: [
      { type: 'waypoint', label: 'TAKE OVERWATCH RIDGE', x: -510, z: -405, radius: 8.5 },
      { type: 'combat', label: 'ELIMINATE CARTEL SPOTTERS', x: -510, z: -405, count: 5 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Sweep the ridge and drop every spotter tracking our plates.' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Highway is blind to them now.' },
    ],
  },
  {
    id: 36, act: 4, code: 'M36', title: 'Highland Signal Flare',
    region: 'MOUNT LEONIDA', type: 'phone', reward: 5100, wantedLevel: 0, timeLimit: null, parTime: 48,
    summary: 'Locate the Mount Leonida plateau drop zone and call Elena ([P]) for an air-dropped getaway tune.',
    objectives: [
      { type: 'waypoint', label: 'REACH PLATEAU DROP ZONE', x: -605, z: -505, radius: 9.0 },
      { type: 'phone', label: 'CALL ELENA ON PHONE [P]', contactId: 'elena' },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'Reach the Leonida plateau and call me [P] so I can sync your getaway car.' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Delivery synced — ready for Starlight Residence Hills!' },
    ],
  },
  {
    id: 37, act: 4, code: 'M37', title: 'Bunker Breach',
    region: 'MOUNT LEONIDA', type: 'combat', reward: 6000, wantedLevel: 3, timeLimit: null, parTime: 82,
    summary: 'Clear the hidden Mount Leonida cliffside bunker holding bank vault blueprints.',
    objectives: [
      { type: 'combat', label: 'BREACH BUNKER GARRISON', x: -540, z: -435, count: 7 },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'The National Bank blueprints are locked inside that ridge bunker. Tear it open!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Blueprints in hand! Vice City National Bank is wide open.' },
    ],
  },
  {
    id: 38, act: 4, code: 'M38', title: 'Highland Manhunt',
    region: 'MOUNT LEONIDA', type: 'escape', reward: 6200, wantedLevel: 4, timeLimit: null, parTime: 90,
    summary: 'Outrun a 4-Star ranger and VCPD pursuit down from Mount Leonida toward the city pass.',
    objectives: [
      { type: 'escape', label: 'LOSE 4-STAR HIGHLAND HEAT' },
      { type: 'waypoint', label: 'REACH NORTHWEST PASS', x: -375, z: -340, radius: 9.5 },
    ],
    introDialogue: [
      { speaker: 'DISPATCH', text: '4-Star pursuit in Mount Leonida sector! All interceptors converge!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Clear of the pass without a scratch.' },
    ],
  },
  {
    id: 39, act: 4, code: 'M39', title: 'Thermite Express',
    region: 'MOUNT LEONIDA', type: 'race', reward: 6400, wantedLevel: 1, timeLimit: 115, parTime: 66,
    summary: 'Transport vault thermite from Mount Leonida straight south into Starlight Residence Hills.',
    objectives: [
      { type: 'waypoint', label: 'PICK UP THERMITE CRATE', x: -550, z: -490, radius: 8.5 },
      { type: 'waypoint', label: 'STASH IN STARLIGHT HILLS', x: -520, z: -120, radius: 10.0 },
    ],
    introDialogue: [
      { speaker: 'DEX', text: 'Keep that thermite cool and haul it south to Starlight Residence Hills before dawn!' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Thermite rigged and ready for the big vault.' },
    ],
  },
  {
    id: 40, act: 4, code: 'M40', title: 'Act IV Finale: Leonida Reckoning',
    region: 'MOUNT LEONIDA', type: 'combat', reward: 7500, wantedLevel: 3, timeLimit: null, parTime: 95,
    cutscene: 'friends_farewell',
    moralChoice: {
      id: 'm40_reckoning',
      title: 'The Cartel Surrender',
      prompt: 'The wounded cartel lieutenant offers to hand over Starlight Hills codes if you let him walk away alive.',
      optionA: {
        label: 'ACCEPT THE TRUCE & HONOR THE DEAL',
        desc: 'Keep your word, gain +20 Crew Respect, and bid Rafael a peaceful farewell.',
      },
      optionB: {
        label: 'EXECUTE THE LIEUTENANT & SEIZE EVERYTHING',
        desc: 'Take the codes by force and claim $5,000 from his war chest.',
        bonusCredits: 5000,
      },
    },
    summary: 'Defeat the cartel commander’s ridge escort in Mount Leonida and descend to Starlight Hills.',
    objectives: [
      { type: 'combat', label: 'DESTROY COMMANDER ESCORT', x: -590, z: -520, count: 7 },
      { type: 'waypoint', label: 'DESCEND TO STARLIGHT HILLS', x: -545, z: -160, radius: 10.0 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Last obstacle before the Bank Heist — wipe their mountain command!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Act IV conquered! Now we take Starlight Hills and the Grand Union Bank!' },
    ],
  },

  // ACT V (41–50): STARLIGHT RESIDENCE HILLS & UNION BANK
  {
    id: 41, act: 5, code: 'M41', title: 'Starlight Mansion Gate',
    region: 'STARLIGHT HILLS', type: 'waypoint', reward: 6800, wantedLevel: 0, timeLimit: null, parTime: 58,
    summary: 'Scout the Starlight Residence Hills estate belonging to the Vice City Bank chairman.',
    objectives: [
      { type: 'waypoint', label: 'SCOUT CHAIRMAN ESTATE GATE', x: -540, z: -60, radius: 9.0 },
    ],
    introDialogue: [
      { speaker: 'RAFAEL', text: 'The bank chairman lives up in Starlight Residence Hills. Clone his keycard tonight.' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Gate codes and biometric print cloned.' },
    ],
  },
  {
    id: 42, act: 5, code: 'M42', title: 'Estate Security Sweep',
    region: 'STARLIGHT HILLS', type: 'combat', reward: 7200, wantedLevel: 2, timeLimit: null, parTime: 78,
    summary: 'Neutralize private bodyguards patrolling the Starlight Residence Hills terrace.',
    objectives: [
      { type: 'combat', label: 'ELIMINATE ESTATE GUARDS', x: -565, z: 35, count: 6 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Private detail spotted on the terrace. Quietly or loud — take them out.' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Vault override fob acquired from the master safe!' },
    ],
  },
  {
    id: 43, act: 5, code: 'M43', title: 'Chairman’s Supercar',
    region: 'STARLIGHT HILLS', type: 'hijack', reward: 7500, wantedLevel: 2, timeLimit: null, parTime: 74,
    summary: 'Steal the chairman’s armored getaway car from Starlight Hills and stage it by the National Bank.',
    objectives: [
      { type: 'hijack', label: 'BOOST CHAIRMAN SUPERCAR', x: -610, z: 120, radius: 8.5 },
      { type: 'waypoint', label: 'STAGE BEHIND NATIONAL BANK', x: -192, z: -36, radius: 8.5 },
    ],
    introDialogue: [
      { speaker: 'ELENA', text: 'That car has bulletproof glass and twin turbos. Stage it behind the bank!' },
    ],
    outroDialogue: [
      { speaker: 'ELENA', text: 'Staged and fueled. Everything is set.' },
    ],
  },
  {
    id: 44, act: 5, code: 'M44', title: 'Hills Time Attack',
    region: 'STARLIGHT HILLS', type: 'race', reward: 7400, wantedLevel: 0, timeLimit: 105, parTime: 62,
    summary: 'Test the getaway route from National Bank west into Starlight Residence Hills in 105 seconds.',
    objectives: [
      { type: 'waypoint', label: 'BANK BACK ALLEY', x: -188, z: -28, radius: 8.5 },
      { type: 'waypoint', label: 'STARLIGHT GATEWAY', x: -410, z: -30, radius: 9.5 },
      { type: 'waypoint', label: 'STARLIGHT OVERLOOK', x: -600, z: 95, radius: 10.0 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'Dry run on the escape route — 105 seconds or bust!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: 'Route memorized down to the curb.' },
    ],
  },
  {
    id: 45, act: 5, code: 'M45', title: 'Final Crew Check-In',
    region: 'STARLIGHT HILLS', type: 'phone', reward: 7000, wantedLevel: 0, timeLimit: null, parTime: 50,
    summary: 'Meet at the Starlight Hills overlook and call Dex ([P]) to trigger the bank power grid blackout.',
    objectives: [
      { type: 'waypoint', label: 'STAND AT STARLIGHT OVERLOOK', x: -580, z: -180, radius: 9.0 },
      { type: 'phone', label: 'CALL DEX TO CUT GRID [P]', contactId: 'dex' },
    ],
    introDialogue: [
      { speaker: 'DEX', text: 'Give me the word on your phone [P] and I drop Downtown grid cameras for ten minutes.' },
    ],
    outroDialogue: [
      { speaker: 'DEX', text: 'Alarms blinded. Time to hit the Grand Union Bank!' },
    ],
  },
  {
    id: 46, act: 5, code: 'M46', title: 'Grand Union: Breach',
    region: 'DOWNTOWN VICE', type: 'combat', reward: 8500, wantedLevel: 3, timeLimit: null, parTime: 85,
    summary: 'Heist Part 1: Storm the Vice City National Bank lobby and eliminate armed vault guards.',
    objectives: [
      { type: 'waypoint', label: 'ENTER NATIONAL BANK PLAZA', x: -182, z: -28, radius: 7.5 },
      { type: 'combat', label: 'CLEAR BANK LOBBY GUARDS', x: -182, z: -28, count: 7 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'Masks on! Everyone down! Clearing the lobby security now!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Lobby secured! Setting thermite on the main vault door!' },
    ],
  },
  {
    id: 47, act: 5, code: 'M47', title: 'Grand Union: The Vault',
    region: 'DOWNTOWN VICE', type: 'waypoint', reward: 9500, wantedLevel: 4, timeLimit: 60, parTime: 36,
    summary: 'Heist Part 2: Crack the inner gold vault and haul the bullion to the getaway car in 60s.',
    objectives: [
      { type: 'waypoint', label: 'COLLECT GOLD BULLION', x: -195, z: -28, radius: 6.5 },
      { type: 'waypoint', label: 'LOAD GETAWAY CAR', x: -162, z: -18, radius: 7.0 },
    ],
    introDialogue: [
      { speaker: 'LUCIA', text: 'SWAT breaches in 60 seconds! Load those gold bars into the trunk!' },
    ],
    outroDialogue: [
      { speaker: 'LUCIA', text: '$50 million in bullion loaded! Hit the gas!' },
    ],
  },
  {
    id: 48, act: 5, code: 'M48', title: 'Grand Union: SWAT Breakout',
    region: 'DOWNTOWN VICE', type: 'combat', reward: 10000, wantedLevel: 5, timeLimit: null, parTime: 96,
    moralChoice: {
      id: 'm48_vault_escape',
      title: 'The Fate of the Empire',
      prompt: 'With $50M in bullion secured and SWAT breaking the perimeter, Lucia asks: do we stay to rule Leonida, or vanish beyond the horizon?',
      optionA: {
        label: 'STAY & CLAIM VICE CITY’S CROWN',
        desc: 'Take over Ocean Drive, Downtown, Harbor & Leonida as permanent rulers.',
      },
      optionB: {
        label: 'LEAVE WITH THE GOLD AT SUNSET',
        desc: 'Unlock Ending C: Sunset Departure—take the fortune and disappear cleanly.',
      },
    },
    summary: 'Heist Part 3: Fight through 8 VCPD tactical officers and decide your endgame.',
    objectives: [
      { type: 'combat', label: 'BREAK VCPD SWAT PERIMETER', x: -145, z: 65, count: 8 },
    ],
    introDialogue: [
      { speaker: 'DISPATCH', text: '5-STAR BANK HEIST IN PROGRESS! All SWAT units and Air-One deployed!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Perimeter shattered! Head west into Starlight Residence Hills!' },
    ],
  },
  {
    id: 49, act: 5, code: 'M49', title: '5-Star Helicopter Survival',
    region: 'STARLIGHT HILLS', type: 'escape', reward: 12500, wantedLevel: 5, timeLimit: null, parTime: 105,
    summary: 'Heist Part 4: Outlast and lose the 5-Star VCPD Helicopter & cruiser pursuit in Starlight Hills.',
    objectives: [
      { type: 'escape', label: 'SURVIVE & LOSE 5-STAR CHOPPER' },
      { type: 'waypoint', label: 'HIDE IN STARLIGHT ESTATE BUNKER', x: -575, z: 40, radius: 10.0 },
    ],
    introDialogue: [
      { speaker: 'VCPD_AIR', text: 'Air-One has visual on the gold getaway car! Keep spotlight locked!' },
      { speaker: 'LUCIA', text: 'Climb into Starlight Residence Hills — lose that chopper spotlight!' },
    ],
    outroDialogue: [
      { speaker: 'MARCUS', text: 'Air-One peeled off! We shook a 5-Star manhunt!' },
    ],
  },
  {
    id: 50, act: 5, code: 'M50', title: 'Neon Tide Finale: Kings of Vice',
    region: 'VICE HARBOR', type: 'waypoint', reward: 25000, wantedLevel: 0, timeLimit: null, parTime: 85,
    weaponUnlock: 'Golden SMG',
    cutscene: 'crew_toast',
    isEndingFinale: true,
    summary: 'Grand Finale: Collect the Union Bank ledger, switch [TAB] to your partner, and toast at Vice Harbor Pier 2.',
    objectives: [
      { type: 'waypoint', label: 'RENDEZVOUS AT UNION BANK PLAZA', x: -182, z: -28, radius: 8.0 },
      { type: 'switch', label: 'SWITCH CHARACTER [TAB] FOR EXTRACTION', targetChar: 'any' },
      { type: 'waypoint', label: 'TOAST AT HARBOR PIER 2 HELIPAD', x: 94, z: -195, radius: 8.5 },
    ],
    introDialogue: [
      { speaker: 'MARCUS', text: 'We pulled off the Grand Union Heist and own every district from Mount Leonida to Starlight Hills.' },
      { speaker: 'LUCIA', text: 'Meet at Union Bank, then bring the crew to Vice Harbor Pier 2 for the final toast!' },
    ],
    outroDialogue: [
      { speaker: 'RAFAEL', text: '50 contracts cleared. Neon Tide conquered. Welcome to the top of Vice City!' },
    ],
  },
];

export const MISSIONS_50 = RAW_MISSIONS_50.map((m) => ({
  ...m,
  medalThresholds: m.medalThresholds || {
    gold: m.parTime || 60,
    silver: Math.round((m.parTime || 60) * 1.45),
    bronze: Math.round((m.parTime || 60) * 2.2),
  },
}));
