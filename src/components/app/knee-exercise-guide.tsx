import Link from "next/link";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, ClipboardList, Info, PlayCircle, Video } from "lucide-react";
import { ExerciseMedia, resolveExerciseMediaSrc } from "../ui/exercise-media";
import "./exercise-guide.css";

function isVideoMedia(src: string | null) {
  return Boolean(src && /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(src));
}

const defaultExerciseSteps: Record<string, string[]> = {
  "seated-leg-raise": [
    "นั่งบนเก้าอี้ที่มั่นคง หลังตรง วางเท้าทั้งสองข้างบนพื้น",
    "หันด้านข้างให้กล้อง ให้เห็นไหล่ สะโพก เข่า และข้อเท้าของขาที่ฝึกครบ",
    "ค่อย ๆ เหยียดเข่าข้างที่ฝึก ยกเท้าขึ้น โดยไม่ลุกจากเก้าอี้หรือโยกลำตัว",
    "ค่อย ๆ ลดเท้ากลับสู่ท่าเริ่มต้น ถือเป็น 1 ครั้ง",
  ],
  "demo-knee-extension": [
    "นั่งบนเก้าอี้ที่มั่นคง หลังตรง วางเท้าทั้งสองข้างบนพื้น",
    "หันด้านข้างให้กล้อง ให้เห็นไหล่ สะโพก เข่า และข้อเท้าของขาที่ฝึกครบ",
    "ค่อย ๆ เหยียดเข่าข้างที่ฝึก ยกเท้าขึ้น โดยไม่ลุกจากเก้าอี้หรือโยกลำตัว",
    "ค่อย ๆ ลดเท้ากลับสู่ท่าเริ่มต้น ถือเป็น 1 ครั้ง",
  ],
  "seated-trunk": [
    "นั่งบนเก้าอี้ที่มั่นคง หลังตรง วางเท้าทั้งสองข้างราบกับพื้น",
    "หันด้านหน้าเข้าหากล้อง ให้เห็นศีรษะ ไหล่ และลำตัวชัดเจน",
    "ควบคุมแกนกลางลำตัวให้ตั้งตรงและสมดุล เคลื่อนไหวอย่างช้า ๆ ตามคำแนะนำ",
    "ค่อย ๆ กลับมาสู่ท่าตั้งตรงอย่างนุ่มนวล หายใจเข้าออกตามปกติ",
  ],
  "ankle-pump": [
    "นั่งบนเก้าอี้ที่มั่นคง หลังตรง วางส้นเท้าหรือพักขาข้างที่ฝึกในท่าที่สบาย",
    "จัดมุมกล้องด้านข้างให้เห็นข้อเท้าและปลายเท้าข้างที่ฝึกชัดเจน",
    "ค่อย ๆ กระดกปลายเท้าขึ้นเข้าหาหน้าแข้งจนสุดช่วงที่ทำได้ แล้วค้างไว้สั้น ๆ",
    "ค่อย ๆ กดปลายเท้าลงกลับสู่ท่าเริ่มต้นอย่างช้า ๆ ถือเป็น 1 ครั้ง",
  ],
  "sit-to-stand": [
    "นั่งค่อนมาด้านหน้าของเก้าอี้ที่มั่นคง วางเท้าทั้งสองข้างห่างกันประมาณช่วงสะโพก",
    "หันด้านข้างให้กล้อง ให้เห็นลำตัว สะโพก และเข่าครบตลอดการเคลื่อนไหว",
    "โน้มตัวไปด้านหน้าเล็กน้อย แล้วค่อย ๆ ออกแรงขาทั้งสองข้างเพื่อลุกขึ้นยืนตรง",
    "ค่อย ๆ ย่อสะโพกนั่งกลับลงบนเก้าอี้อย่างช้า ๆ ควบคุมจังหวะ ถือเป็น 1 ครั้ง",
  ],
  bridging: [
    "นอนหงายบนเบาะหรือเสื่อฝึก ชันเข่าทั้งสองข้างขึ้น วางเท้าราบกับพื้น แขนวางข้างลำตัว",
    "จัดมุมกล้องด้านข้างให้เห็นลำตัว สะโพก และเข่าชัดเจน",
    "ค่อย ๆ ออกแรงดันเท้าและยกสะโพกขึ้นจนลำตัวและต้นขาอยู่ในแนวเดียวกัน",
    "ค่อย ๆ วางสะโพกลงกลับสู่เบาะอย่างช้า ๆ ถือเป็น 1 ครั้ง",
  ],
};

function resolveExerciseSteps(code: string | undefined, tutorial: string | null | undefined, targetSets: number, targetReps: number) {
  const customLines = (tutorial ?? "")
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:\d+[.)]|[-•])\s*/, "").trim())
    .filter(Boolean);

  const base = customLines.length
    ? customLines
    : (code && defaultExerciseSteps[code]) || [
        "เตรียมพื้นที่ให้ปลอดภัยและจัดตำแหน่งกล้องให้เห็นส่วนที่ฝึกชัดเจน",
        "เคลื่อนไหวอย่างช้า ๆ เต็มช่วงที่รู้สึกสบายโดยไม่กลั้นหายใจ",
        "กลับสู่ท่าเริ่มต้นอย่างนุ่มนวลก่อนเริ่มครั้งถัดไป",
      ];

  const targetStep = targetSets > 0 && targetReps > 0
    ? `ทำตามแผนของคุณ: ${targetSets} เซต เซตละ ${targetReps} ครั้ง`
    : "ทำตามจำนวนเซตและครั้งที่แพทย์กำหนดในแผนของคุณ";

  return [...base, targetStep];
}

export function ExerciseVideoSection({
  name,
  mediaKey,
  videoUrl,
}: {
  name: string;
  mediaKey?: string | null;
  videoUrl?: string | null;
}) {
  const resolvedMedia = resolveExerciseMediaSrc(mediaKey);
  const resolvedVideo = resolveExerciseMediaSrc(videoUrl) || (isVideoMedia(resolvedMedia) ? resolvedMedia : null);
  const posterImage = resolvedMedia && !isVideoMedia(resolvedMedia) ? resolvedMedia : null;

  return (
    <section className="guide-card" aria-labelledby="guide-video-title">
      <div className="guide-card-head">
        <div className="guide-card-title">
          <Video size={18} aria-hidden="true" />
          <h2 id="guide-video-title">วิดีโอสาธิตท่าฝึก</h2>
        </div>
      </div>

      <div className="guide-video-frame">
        {resolvedVideo ? (
          <video
            className="guide-video-player"
            controls
            playsInline
            preload="metadata"
            poster={posterImage ?? undefined}
          >
            <source src={resolvedVideo} />
            เบราว์เซอร์ไม่รองรับการเล่นวิดีโอสาธิต
          </video>
        ) : (
          <div className="guide-video-empty">
            {posterImage && (
              <img src={posterImage} alt="" className="guide-video-backdrop" aria-hidden="true" />
            )}
            <div className="guide-video-empty-content">
              <span className="guide-video-icon" aria-hidden="true">
                <PlayCircle size={28} strokeWidth={1.85} />
              </span>
              <strong>ยังไม่มีวิดีโอสาธิตสำหรับท่า {name}</strong>
              <p>เมื่อแพทย์หรือนักกายภาพบำบัดเพิ่มวิดีโอตัวอย่าง คุณจะสามารถกดเล่นดูการเคลื่อนไหวได้ที่นี่</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function ExerciseInstructions({
  code,
  name = "ท่าฝึก",
  mediaKey,
  tutorial,
  instructions,
  targetSets,
  targetReps,
  showVideo = true,
}: {
  code?: string;
  name?: string;
  mediaKey?: string | null;
  tutorial?: string | null;
  instructions?: string | null;
  targetSets: number;
  targetReps: number;
  showVideo?: boolean;
}) {
  const steps = resolveExerciseSteps(code, tutorial, targetSets, targetReps);

  return (
    <>
      {showVideo && <ExerciseVideoSection name={name} mediaKey={mediaKey} />}

      <section className="guide-card" aria-labelledby="guide-steps-title">
        <div className="guide-card-head">
          <div className="guide-card-title">
            <ClipboardList size={18} aria-hidden="true" />
            <h2 id="guide-steps-title">วิธีทำทีละขั้นตอน</h2>
          </div>
        </div>

        {instructions && (
          <div className="guide-doctor-note">
            <Info size={16} aria-hidden="true" />
            <div>
              <strong>คำแนะนำจากทีมรักษา</strong>
              <p>{instructions}</p>
            </div>
          </div>
        )}

        <ol className="guide-step-list">
          {steps.map((step, index) => (
            <li key={index}><span>{step}</span></li>
          ))}
        </ol>
      </section>

      <section className="guide-caution" aria-labelledby="guide-caution-title">
        <AlertTriangle size={20} aria-hidden="true" />
        <div>
          <h2 id="guide-caution-title">ข้อควรระวัง</h2>
          <p>หากมีอาการเจ็บ ปวดข้อ เวียนศีรษะ หรือรู้สึกผิดปกติ ให้หยุดพักทันทีและแจ้งทีมรักษา</p>
        </div>
      </section>
    </>
  );
}

export function ExerciseGuidePage({
  code,
  name,
  english,
  moduleNumber,
  sideLabel,
  cameraView,
  mediaKey,
  tutorial,
  instructions,
  cameraHref,
  canStart,
  completed = false,
  backHref = "/patient/exercises",
  backLabel = "กลับไปหน้าท่าฝึก",
  targetSets,
  targetReps,
}: {
  code?: string;
  name: string;
  english?: string;
  moduleNumber?: number;
  sideLabel?: string | null;
  cameraView?: string | null;
  mediaKey?: string | null;
  tutorial?: string | null;
  instructions?: string | null;
  cameraHref: string;
  canStart: boolean;
  completed?: boolean;
  backHref?: string;
  backLabel?: string;
  targetSets: number;
  targetReps: number;
}) {
  return (
    <article className="guide-page">
      <Link className="guide-back-link" href={backHref}>
        <ArrowLeft size={16} aria-hidden="true" />
        <span>{backLabel}</span>
      </Link>

      <section className="guide-hero-card" aria-label={`ภาพรวมท่าฝึก ${name}`}>
        <div className="guide-hero-media">
          <ExerciseMedia mediaKey={mediaKey} name={name} variant="guide" zoomable />
        </div>

        <div className="guide-hero-copy">
          <div className="guide-pills">
            {moduleNumber !== undefined && <span className="guide-pill">หมวด {moduleNumber}</span>}
            {sideLabel && sideLabel !== "ไม่แยกข้าง" && <span className="guide-pill is-side">{sideLabel}</span>}
            {completed && (
              <span className="guide-pill is-done">
                <CheckCircle2 size={13} aria-hidden="true" />
                <span>ครบเป้าวันนี้แล้ว</span>
              </span>
            )}
          </div>

          <div className="guide-heading">
            <h1>{name}</h1>
            {english && <p>{english}</p>}
          </div>

          <dl className="guide-specs">
            <div className="guide-spec-tile">
              <dt>มุมกล้อง</dt>
              <dd>{cameraView === "side" ? "ด้านข้าง" : cameraView === "front" ? "ด้านหน้า" : cameraView || "ตามคำแนะนำ"}</dd>
            </div>
            <div className="guide-spec-tile">
              <dt>ข้างที่ฝึก</dt>
              <dd>{sideLabel || "ไม่แยกข้าง"}</dd>
            </div>
            {targetSets > 0 && targetReps > 0 && (
              <div className="guide-spec-tile" data-wide="true">
                <dt>เป้าหมายวันนี้</dt>
                <dd>{targetSets} เซต · {targetReps} ครั้งต่อเซต</dd>
              </div>
            )}
          </dl>

          {canStart && (
            <div className="guide-hero-actions">
              <Link className="guide-start-btn" href={cameraHref}>
                <span>เริ่มฝึกท่านี้</span>
                <span className="guide-start-arrow" aria-hidden="true">
                  <ArrowRight size={18} strokeWidth={2.25} />
                </span>
              </Link>
            </div>
          )}
        </div>
      </section>

      <ExerciseVideoSection name={name} mediaKey={mediaKey} />
      <ExerciseInstructions
        code={code}
        name={name}
        mediaKey={mediaKey}
        tutorial={tutorial}
        instructions={instructions}
        targetSets={targetSets}
        targetReps={targetReps}
        showVideo={false}
      />
    </article>
  );
}

// Backward-compatible exports
export const KneeExerciseGuide = ExerciseGuidePage;
export function KneeExerciseInstructions(props: {
  code?: string;
  name?: string;
  mediaKey?: string | null;
  tutorial?: string | null;
  instructions?: string | null;
  targetSets: number;
  targetReps: number;
  showVideo?: boolean;
}) {
  return <ExerciseInstructions code={props.code ?? "seated-leg-raise"} {...props} />;
}
