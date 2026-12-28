import path from "node:path";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url);
const load = name => jiti.import(path.resolve(`src/lib/${name}.ts`));
const { jointAngle, measurementAngle } = await load("pose/cycle");
const { bindExerciseCriteria } = await load("pose/exercise-definition");
const { seatedLegRaise, legacyV2SeatedLegRaise } = await load("pose/exercises/seated-leg-raise");
const { medicalCameraKneeExtension } = await load("pose/exercises/camera-knee-extension");
const { poseEngine } = await load("pose/engines/registry");
const { kneeMetricConvention, historicalKneeAngle, includedToKneeFlexion } = await load("pose/knee-angle");
const { effectivePlanCriteria, medicalPlanRanges } = await load("plan-criteria");
const { KneePreparation } = await load("pose/exercises/knee-preparation");
let checks = 0;
function check(value, expected, label) { assert.deepEqual(value, expected, label); checks++; }
function near(value, expected, label) { assert.ok(value !== null && Math.abs(value - expected) < 1e-8, `${label}: ${value} vs ${expected}`); checks++; }
const binding = { metricId: 1, checkpointIds: { start: 1, peak: 2, returned: 3 } };
function vector(criteria, flexion, width, height, mirror = false) {
  const points = Array.from({ length: 33 }, () => ({ x: .5, y: .5, z: 0, visibility: 1 }));
  const [hip,knee,ankle] = criteria.landmarks;
  const sign = mirror ? -1 : 1;
  const sx = criteria.coordinates === "image-2d" ? width : 1;
  const sy = criteria.coordinates === "image-2d" ? height : 1;
  const length = criteria.coordinates === "image-2d" ? 80 : .1;
  points[knee] = { x:.5,y:.5,z:0,visibility:1 };
  points[hip] = { x:.5-sign*length/sx,y:.5,z:0,visibility:1 };
  points[ankle] = { x:.5+sign*length*Math.cos(flexion*Math.PI/180)/sx,y:.5+length*Math.sin(flexion*Math.PI/180)/sy,z:0,visibility:1 };
  if (criteria.preparation) points[criteria.preparation.shoulder] = { ...points[hip], y:points[hip].y-length/sy };
  return points;
}
for (const definition of [seatedLegRaise, medicalCameraKneeExtension]) for (const side of ["left","right"]) {
  const criteria = bindExerciseCriteria(definition, side, binding);
  const engine = poseEngine(criteria);
  check(criteria.definitionVersion, 2, "new metric definition");
  check(engine.validCriteria(criteria), true, "descending criteria valid");
  for (const coordinates of ["image-2d","world-3d"]) for (const [width,height] of [[640,480],[1280,720],[480,640]]) for (const mirror of [false,true]) for (const flexion of [0,30,60,90,120,135]) {
    const c = { ...criteria, coordinates };
    const points = vector(c,flexion,width,height,mirror);
    near(jointAngle(points,c,width,height),180-flexion,"geometric included angle");
    near(measurementAngle(points,c,width,height),flexion,"medical measurement");
    near(engine.measure(points,c,width,height),flexion,"engine measurement");
  }
  for (const corrupt of [p=>{p[criteria.landmarks[2]]=undefined;}, p=>{p[criteria.landmarks[1]].x=NaN;}, p=>{p[criteria.landmarks[0]].visibility=0;}, p=>{p[criteria.landmarks[0]]={...p[criteria.landmarks[1]]};}]) {
    const points=vector(criteria,30,640,480);corrupt(points);
    check(engine.measure(points,criteria,640,480),null,"invalid/missing/low-confidence landmark rejected");
  }
  check(engine.measure(vector(criteria,30,640,480),criteria,0,480),null,"invalid capture width rejected");
  const gate=new KneePreparation();let preparation;
  const points=vector(criteria,90,640,480);
  for(let at=1000;at<=1800;at+=100) preparation=gate.update(points,criteria,640,480,at,true,{phase:"preparing",completedReps:0});
  near(preparation.knee,90,"preparation knee uses flexion");
  near(preparation.torso,90,"torso convention unchanged");
  const run=(c,angles)=>{const counter=poseEngine(c).createCounter(c);let at=1000;for(const angle of angles){counter.sample(angle,at,1);at+=200;}return counter;};
  for(const endpoint of [0,15,25,30,55]) {
    const old=bindExerciseCriteria(legacyV2SeatedLegRaise,side,binding);
    const medical=run(criteria,[90,90,55,endpoint,endpoint,90,90]);
    const legacy=run(old,[90,90,125,180-endpoint,180-endpoint,90,90]);
    check(medical.repetitions.length,legacy.repetitions.length,"equivalent movement counts unchanged");
    check(medical.repetitions.length,1,"one completed extension and return");
    check(engine.complete(medical.repetitions[0],criteria),true,"server completeness accepts medical repetition");
    check(engine.correct(medical.repetitions[0],criteria),endpoint<=25,"medical target inclusive boundaries");
    near(medical.repetitions[0].peakAngle,endpoint,"extension endpoint is minimum flexion, not maximum");
  }
  const interrupted=run(criteria,[90,90,55,15,null,90,90]);
  check(interrupted.repetitions.length,0,"tracking loss never completes old repetition");
  const outAndBack=run(criteria,[90,90,55,15,15,90,90]);
  outAndBack.interrupt();outAndBack.sample(90,5000);check(outAndBack.repetitions.length,1,"pause preserves completed repetition");
  for(const bad of [-1,181,NaN,Infinity]) check(engine.complete({...outAndBack.repetitions[0],peakAngle:bad},criteria),false,"invalid angle rejected by save evaluation");
  check(engine.validCriteria({...criteria,departureMin:150}),false,"inverted threshold rejected");
}
const metric={definition_version:1,metric_code:"knee-left",landmark_a:"LEFT_HIP",landmark_b:"LEFT_KNEE",landmark_c:"LEFT_ANKLE",reference_axis:null,label_th:"legacy"};
check(kneeMetricConvention("seated-leg-raise",metric),"included","explicit historical definition recognized");
check(historicalKneeAngle(165,"included"),15,"legacy result converted exactly once");
check(historicalKneeAngle(15,"knee-flexion"),15,"medical result not double-converted");
check(kneeMetricConvention("seated-leg-raise",{...metric,definition_version:99}),"unknown","unknown version never guessed");
check(kneeMetricConvention("seated-leg-raise",{...metric,landmark_b:"LEFT_HIP"}),"unknown","other joint never converted");
check(historicalKneeAngle(165,"unknown"),null,"unknown numeric result withheld");
for(const bad of [-10,190,NaN,Infinity,null]) check(includedToKneeFlexion(bad),null,"unsigned invalid angle rejected");
const oldRows=[{source:"image-2d",side:"left",phase:"peak",min_value:150,max_value:175},{source:"image-2d",side:"left",phase:"torso",min_value:85,max_value:120}];
const before=JSON.stringify(oldRows);
const converted=medicalPlanRanges(oldRows,1);
check([converted[0].min_value,converted[0].max_value],[5,30],"immutable old doctor range converted");
check([converted[1].min_value,converted[1].max_value],[85,120],"torso override unchanged");
check(JSON.stringify(oldRows),before,"original doctor rows unchanged");
const view=effectivePlanCriteria(seatedLegRaise,oldRows,1);
check(view[0].peak,{min:5,max:30},"doctor UI receives medical values");
check(view[1].peak,{min:0,max:25},"other side uses base medical range");
assert.throws(()=>medicalPlanRanges(oldRows,99));checks++;
console.log(JSON.stringify({kneeFlexionChecks:checks,landmarkVectors:"0/30/60/90/120/135, both sides, mirrored, image aspect ratios and world-3d",physicalOrClinicalAccuracyTested:false}));
