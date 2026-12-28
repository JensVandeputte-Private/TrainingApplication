// plan.js — het standaardschema. Dit wordt alleen gebruikt de allereerste keer
// (of als je in de app op "Standaardschema terugzetten" tikt).
// Daarna pas je het schema aan in de app zelf, en wordt het in de database bewaard.
//
// Velden van een oefening:
//   id    vaste code, verandert nooit (zo blijft je geschiedenis gekoppeld, ook als je de naam wijzigt)
//   n     naam
//   a     korte toevoeging onder de naam (optioneel)
//   s     aantal sets
//   r     reps, als tekst (bv. "8-12")
//   rest  rusttijd in seconden (0 = geen timer)
//   c     true = cardio (je vult minuten in i.p.v. kg en reps)
//   t     tip
//   alts  vervangers die je met "Wisselen" kan kiezen

const CARDIO = ['Incline walk', 'Fiets', 'Roeier', 'Crosstrainer', 'Stairmaster'];

export const DEFAULT_PLAN = {
  days: [
    { id: 'ua', name: 'Upper A', focus: 'Borst & rug', x: [
      { id: 'ua1', n: 'Dumbbell bench press', a: 'of chest press machine', s: 3, r: '6-10', rest: 150, t: 'Zwaarste oefening eerst. Stop 1-2 herhalingen voor falen.', alts: ['Chest press machine', 'Smith bench press', 'Barbell bench press'] },
      { id: 'ua2', n: 'Lat pulldown, brede greep', s: 3, r: '8-12', rest: 120, t: 'Borst omhoog, ellebogen richting je heupen.', alts: ['Assisted pull-up', 'Pull-up', '1-arm cable pulldown'] },
      { id: 'ua3', n: 'Incline dumbbell press 30°', a: 'of incline machine press', s: 3, r: '8-12', rest: 90, t: 'Bovenste borst, gecontroleerd zakken.', alts: ['Incline machine press', 'Incline Smith press'] },
      { id: 'ua4', n: 'Seated cable row', s: 3, r: '8-12', rest: 90, t: 'Schouderbladen samenknijpen, niet zwaaien met je rug.', alts: ['Machine row', '1-arm dumbbell row', 'Chest-supported row'] },
      { id: 'ua5', n: 'Lateral raise', a: 'dumbbell of kabel', s: 3, r: '12-15', rest: 60, t: 'Licht en gecontroleerd. Laatste set mag tot falen.', alts: ['Cable lateral raise', 'Machine lateral raise', 'Close grip shoulder press'] },
      { id: 'ua6', n: 'Biceps curl', a: 'dumbbell', s: 3, r: '10-12', rest: 0, g: 'ss-ua', t: 'Superset: meteen door naar de triceps pushdown.', alts: ['Cable curl', 'Machine curl', 'Barbell curl'] },
      { id: 'ua7', n: 'Triceps pushdown', a: 'kabel', s: 3, r: '10-15', rest: 75, g: 'ss-ua', t: 'Rust pas na beide oefeningen.', alts: ['Overhead cable extension', 'Dip machine', 'Skull crushers'] },
      { id: 'ua8', n: 'Finisher: incline walk of fiets', s: 1, r: '10-12 min', rest: 0, c: true, t: 'Stevig tempo: je kan nog net praten.', alts: CARDIO },
    ]},
    { id: 'la', name: 'Lower A', focus: 'Quadriceps', x: [
      { id: 'la1', n: 'Hack squat', a: 'of leg press', s: 4, r: '6-10', rest: 150, t: 'Zwaarste oefening van de dag. Diep zakken met je rug tegen het kussen.', alts: ['Leg press', 'Smith squat', 'Goblet squat'] },
      { id: 'la2', n: 'Romanian deadlift', a: 'dumbbells', s: 3, r: '8-10', rest: 120, t: 'Heupen naar achter, knieën licht gebogen, dumbbells tegen je benen. Stop als je rug wil bollen.', alts: ['Back extension', 'Cable pull-through', 'Smith RDL'] },
      { id: 'la3', n: 'Bulgarian split squat', a: 'of walking lunges / goblet squat', s: 3, r: '8-10 per been', rest: 90, t: 'Kg = per dumbbell. Reps = per been.', alts: ['Leg press', 'Walking lunges', 'Goblet squat', 'Step-ups'] },
      { id: 'la4', n: 'Leg extension', s: 3, r: '12-15', rest: 60, t: '1 sec stilhouden bovenaan.', alts: ['Leg press, smalle stand', 'Goblet squat'] },
      { id: 'la5', n: 'Seated leg curl', s: 3, r: '10-15', rest: 60, t: 'Langzaam terug laten zakken.', alts: ['Lying leg curl', 'Nordic curl'] },
      { id: 'la6', n: 'Calf raise', a: 'staand of in de leg press', s: 3, r: '12-15', rest: 60, t: 'Volle rek onderaan, 1 sec pauze.', alts: ['Calf raise in leg press', 'Zittende calf raise', 'Smith calf raise'] },
      { id: 'la7', n: 'Cable crunch of plank', s: 3, r: '12-15', rest: 60, t: 'Bij plank: vul seconden in bij reps.', alts: ['Hanging knee raise', 'Dead bug', 'Ab machine'] },
      { id: 'la8', n: 'Finisher: incline walk of fiets', s: 1, r: '10-12 min', rest: 0, c: true, t: 'Stevig tempo: je kan nog net praten.', alts: CARDIO },
    ]},
    { id: 'ub', name: 'Upper B', focus: 'Schouders & rug', x: [
      { id: 'ub1', n: 'Seated dumbbell shoulder press', a: 'of machine', s: 3, r: '6-10', rest: 150, t: 'Zwaarste oefening eerst. Rug tegen de bank.', alts: ['Machine shoulder press', 'Smith shoulder press', 'Arnold press'] },
      { id: 'ub2', n: 'Chest-supported row', a: 'of 1-arm dumbbell row', s: 3, r: '8-12', rest: 120, t: 'Borst op de bank houdt je onderrug vrij.', alts: ['Machine row', 'Seated cable row', 'T-bar row'] },
      { id: 'ub3', n: 'Machine chest press of pec deck', a: 'of cable fly', s: 3, r: '10-12', rest: 90, t: 'Gecontroleerd, volle beweging.', alts: ['Cable fly', 'Dumbbell bench press', 'Dip machine'] },
      { id: 'ub4', n: 'Lat pulldown, smalle greep', a: 'of assisted pull-up', s: 3, r: '10-12', rest: 90, t: 'Andere greep dan op Upper A.', alts: ['Lat pulldown, brede greep', '1-arm cable pulldown', 'Pull-up'] },
      { id: 'ub5', n: 'Reverse pec deck', a: 'of face pull', s: 3, r: '12-15', rest: 60, t: 'Achterkant schouder, goed voor je houding.', alts: ['Face pull', 'Rear delt dumbbell fly'] },
      { id: 'ub6', n: 'Hammer curl', s: 3, r: '10-12', rest: 0, g: 'ss-ub', t: 'Superset: meteen door naar de triceps extension.', alts: ['Rope cable curl', 'Preacher curl', 'Dumbbell curl'] },
      { id: 'ub7', n: 'Overhead triceps extension', a: 'kabel of dumbbell', s: 3, r: '10-15', rest: 75, g: 'ss-ub', t: 'Rust pas na beide oefeningen.', alts: ['Triceps pushdown', 'Skull crushers', 'Dip machine'] },
      { id: 'ub8', n: 'Finisher: intervallen fiets of roeier', s: 1, r: '10 min', rest: 0, c: true, t: '30 sec hard, 60 sec rustig, 6-7 rondes.', alts: CARDIO },
    ]},
    { id: 'lb', name: 'Lower B', focus: 'Bilspieren & hamstrings', x: [
      { id: 'lb1', n: 'Glute bridge', a: 'of hip thrust machine', s: 3, r: '10-12', rest: 90, t: 'Duw door je hielen, knijp 1 sec bovenaan, rug neutraal. Spaart je onderrug.', alts: ['Hip thrust machine', 'Smith hip thrust', 'Cable pull-through'] },
      { id: 'lb2', n: 'Leg press, voeten hoog', a: 'of goblet squat', s: 3, r: '10-12', rest: 120, t: 'Voeten hoog en breed = meer bilspieren en hamstrings.', alts: ['Goblet squat', 'Hack squat, voeten hoog', 'Bulgarian split squat'] },
      { id: 'lb3', n: 'Lying leg curl', s: 3, r: '10-12', rest: 60, t: 'Heupen tegen de bank houden.', alts: ['Seated leg curl', 'Nordic curl'] },
      { id: 'lb4', n: 'Walking lunges', a: 'dumbbells', s: 3, r: '10 per been', rest: 90, t: 'Kg = per dumbbell. Grote stappen, rechtop.', alts: ['Bulgarian split squat', 'Step-ups', 'Reverse lunges'] },
      { id: 'lb5', n: 'Hip abduction machine', s: 3, r: '15-20', rest: 60, t: 'Licht voorover leunen voor meer bilspier.', alts: ['Cable abduction', 'Side walks met band'] },
      { id: 'lb6', n: 'Calf raise, zittend', s: 3, r: '15-20', rest: 60, t: 'Volle rek onderaan.', alts: ['Staande calf raise', 'Calf raise in leg press'] },
      { id: 'lb7', n: 'Hanging knee raise of dead bug', s: 3, r: '10-15', rest: 60, t: 'Knieën gebogen, rustig en gecontroleerd.', alts: ['Cable crunch', 'Plank', 'Ab machine'] },
      { id: 'lb9', n: 'Back extension', a: 'lichaamsgewicht, later met schijf', s: 3, r: '12-15', rest: 60, t: 'Als laatste. Bovenrug licht bol, omhoog met je bilspieren, stoppen bij een rechte lijn.', alts: ['Cable pull-through', 'Reverse hyperextension'] },
      { id: 'lb8', n: 'Finisher: incline walk of fiets', s: 1, r: '10-12 min', rest: 0, c: true, t: 'Stevig tempo: je kan nog net praten.', alts: CARDIO },
    ]},
  ],
};

// Koppeling van de standaardoefeningen aan de oefeningenbibliotheek (voor foto's en uitleg).
export const DEFAULT_REFS = {
  ua1: 'Dumbbell_Bench_Press', ua2: 'Wide-Grip_Lat_Pulldown', ua3: 'Incline_Dumbbell_Press', ua4: 'Seated_Cable_Rows',
  ua5: 'Side_Lateral_Raise', ua6: 'Dumbbell_Bicep_Curl', ua7: 'Triceps_Pushdown', ua8: 'Walking_Treadmill',
  la1: 'Hack_Squat', la2: 'Stiff-Legged_Dumbbell_Deadlift', la3: 'Split_Squat_with_Dumbbells', la4: 'Leg_Extensions',
  la5: 'Seated_Leg_Curl', la6: 'Standing_Calf_Raises', la7: 'Cable_Crunch', la8: 'Bicycling_Stationary',
  ub1: 'Dumbbell_Shoulder_Press', ub2: 'One-Arm_Dumbbell_Row', ub3: 'Leverage_Chest_Press', ub4: 'Close-Grip_Front_Lat_Pulldown',
  ub5: 'Reverse_Machine_Flyes', ub6: 'Hammer_Curls', ub7: 'Cable_Rope_Overhead_Triceps_Extension', ub8: 'Rowing_Stationary',
  lb1: 'Barbell_Glute_Bridge', lb2: 'Leg_Press', lb3: 'Lying_Leg_Curls', lb4: 'Dumbbell_Lunges', lb5: 'Thigh_Abductor',
  lb6: 'Seated_Calf_Raise', lb7: 'Hanging_Leg_Raise', lb9: 'Hyperextensions_Back_Extensions', lb8: 'Walking_Treadmill',
};
for (const d of DEFAULT_PLAN.days) for (const x of d.x) x.ref = DEFAULT_REFS[x.id];
