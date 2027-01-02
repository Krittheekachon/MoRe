import { notFound } from "next/navigation";
import { ProfileView, ProfileEdit, PasswordForm } from "@/components/app/patient-views";
import { ResultsHistory, ResultDetail } from "@/components/app/results-views";
import { readResults } from "@/lib/results-service";
import { trainingDay } from "@/lib/training-calendar";
import { routineNow, testToolsEnabled, validRoutineDate } from "@/lib/routine-clock";
import { accountSession } from "@/lib/account-session";
import { PatientTestTools } from "@/components/app/patient-test-tools";
import { TrainingDayRefresh } from "@/components/app/training-day-refresh";
import { cameraTestEnabled, demoEnabled, demoExerciseCode, isDemoPatient } from "@/lib/demo-policy";
import { TrainingHome, TrainingGuide, TrainingPlanSelection } from "@/components/app/training-views";
import { CameraView } from "@/components/app/camera-view";
import { PoseCamera } from "@/components/app/pose-camera";
import { hasExerciseCriteria } from "@/lib/pose/approved-criteria";
import { exercises, type ExerciseId } from "@/lib/demo-data";
import { requirePatient } from "@/lib/account-session";
import { listTrainingTemplates, readTrainingPlan, readDailyTraining, readTrainingHistory, readCameraAssignment, readExerciseGuideInfo, readRoutineHistory } from "@/lib/training-service";
import { trainingId } from "@/lib/training-api";
import { AccountError } from "@/lib/account-validation";
import { readPatientProgress } from "@/lib/patient-progress";
import { PatientProgressOverview, PatientProgressDetail } from "@/components/app/patient-progress";
import { TrainingFailure } from "@/components/app/training-failure";
import type { DailyTraining, DailyTrainingItem, PatientTrainingPlan, TrainingHistory, TrainingTemplate } from "@/lib/training-types";

export const metadata = { title: "ผู้ป่วย | MoRe" };
export default async function PatientPage({ params, searchParams }: { params: Promise<{ segments?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const segments = (await params).segments || []; const path = segments.join("/"); let content;
  const patient = await requirePatient(path === "change-password");
  const patientId = Number(patient.id);
  const demo = demoEnabled() && await isDemoPatient(patientId);
  const cameraTest = cameraTestEnabled();
  const now = await routineNow(patientId);
  const queryParams = await searchParams;
  const toolsVisible = testToolsEnabled() && queryParams.testTools === "1" && path !== "change-password";
  const simulated = testToolsEnabled() && validRoutineDate((await accountSession()).routineTestDate);
  const trainingRoute = !path || path === "exercises" || path === "plan" || (segments[0] === "exercises" && segments.length === 3 && ["guide", "camera", "result"].includes(segments[2]));
  if (trainingRoute) {
    let today: DailyTraining | undefined;
    let history: TrainingHistory | undefined;
    let templates: TrainingTemplate[] = [];
    let activePlan: PatientTrainingPlan | null = null;
    let assignment: DailyTrainingItem | undefined;
    let failure = "";
    try {
      if (!path) {
        today = await readDailyTraining(patientId, now);
        history = await readTrainingHistory(patientId, now);
      } else if (path === "exercises" || path === "plan") {
        templates = await listTrainingTemplates(patientId); activePlan = await readTrainingPlan(patientId); today = await readDailyTraining(patientId, now);
      }
      else {
        const query = await searchParams;
        if (Object.keys(query).some(key => !["daily", "testTools", "preview"].includes(key))) throw new AccountError("ข้อมูลไม่ถูกต้อง");
        if (segments[2] === "guide" && (query.daily === undefined || query.preview === "1")) {
          assignment = await readExerciseGuideInfo(patientId, segments[1], now, query.preview === "1");
        } else {
          let dailyId;
          if (query.daily === undefined) {
            const today = await readDailyTraining(patientId, now);
            const matches = today.items.filter(item => item.exercise.code === segments[1]);
            if (matches.length !== 1) throw new AccountError("ไม่พบรายการฝึกของคุณ กรุณาเลือกจากแผนวันนี้", 404);
            dailyId = matches[0].id;
          } else dailyId = trainingId(query.daily);
          assignment = await readCameraAssignment(patientId, dailyId, segments[1], segments[2] === "guide", now);
        }
      }
    } catch (error) {
      if (error instanceof AccountError && error.status === 404) notFound();
      failure = error instanceof AccountError ? error.message : "โหลดแผนฝึกไม่สำเร็จ กรุณาลองใหม่";
    }
    if (failure) content = <TrainingFailure message={failure} />;
    else if (!path) content = <TrainingHome patient={patient} today={today!} history={history!} />;
    else if (path === "exercises" || path === "plan") content = <TrainingPlanSelection templates={templates} activePlan={activePlan} today={today} demo={demo} isRootTab={path === "exercises"} />;
    else if (segments[2] === "guide") content = <TrainingGuide item={assignment!} preview={queryParams.preview === "1"} />;
    else if (segments[2] === "camera" && (hasExerciseCriteria(assignment!.exercise.code) || assignment!.exercise.code === demoExerciseCode)) content = <PoseCamera key={assignment!.id} assignment={assignment!} cameraTest={cameraTest && assignment!.exercise.code === demoExerciseCode} demo={demo && assignment!.exercise.code === demoExerciseCode} approvalAvailable={hasExerciseCriteria(assignment!.exercise.code) || ((cameraTest || demo) && assignment!.exercise.code === demoExerciseCode)} />;
    else content = <CameraView key={assignment!.id} id={assignment!.exercise.code} assignment={assignment} resultOnly={segments[2] === "result"} />;
  }
  else if (path === "progress" || path === "progress/calendar" || (segments[0] === "progress" && segments[1] === "exercises" && segments.length === 3)) {
    let data: Awaited<ReturnType<typeof readPatientProgress>> | null = null;
    try {
      data = await readPatientProgress(patientId, segments[1] === "exercises" ? trainingId(segments[2]) : undefined);
    } catch (error) {
      if (error instanceof AccountError && error.status === 404) notFound();
    }
    if (data) {
      const date = validRoutineDate(queryParams.date) ? queryParams.date : data.selected?.date ?? data.today;
      content = data.selected ? <PatientProgressDetail key={data.selected.id} data={data} back={`/patient/progress?date=${date}`} /> : <PatientProgressOverview data={data} initialDate={date} name={patient.full_name} />;
    } else content = <TrainingFailure title="ความก้าวหน้า" back="/patient/progress" message="โหลดความก้าวหน้าไม่สำเร็จ กรุณาลองใหม่" />;
  }
  else if (segments[0] === "sessions" && segments.length === 2) {
    const results = await readResults(patientId, trainingId(segments[1])).catch(error => { if (error instanceof AccountError && error.status === 404) return null; throw error; });
    if (!results) notFound(); content = <ResultDetail session={results[0]} back="/patient/progress" />;
  }
  else if (segments[0] === "progress" && segments[1] === "calendar" && segments.length === 3 && /^\d{4}-\d{2}-\d{2}$/.test(segments[2]) && Number.isFinite(Date.parse(segments[2])) && new Date(segments[2]).toISOString().slice(0, 10) === segments[2]) content = <ResultsHistory sessions={await readResults(patientId)} routines={await readRoutineHistory(patientId)} date={segments[2]} />;
  else if (path === "profile") content = <ProfileView profile={patient} />;
  else if (path === "profile/edit") content = <ProfileEdit initialProfile={patient} />;
  else if (path === "change-password") content = <PasswordForm />;
  else if (exercises.some(e => e.id === segments[1])) {
    const id = segments[1] as ExerciseId;
    if (segments[0] === "progress" && (segments.length === 2 || (segments.length === 3 && segments[2] === "detail"))) content = <ResultsHistory key={id} sessions={await readResults(patientId)} exerciseCode={id} />;
    else notFound();
  } else notFound();
  return <>{segments[2] !== "camera" && path !== "change-password" && <TrainingDayRefresh date={trainingDay(now).date} />}{simulated && <p className="test-date-banner" role="status">กำลังทดสอบวันที่ {trainingDay(now).date} (Asia/Bangkok)</p>}{content}{toolsVisible && <PatientTestTools initial={{ patientName: patient.full_name, hn: patient.hn, date: trainingDay(now).date, simulated }} />}</>;
}
