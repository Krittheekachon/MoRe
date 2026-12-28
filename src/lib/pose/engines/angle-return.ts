import { measurementAngle, pointConfidence, RepetitionCycle } from "../cycle";
import { isKneeFlexion, reversedKneeRange } from "../knee-angle";
import type { CompletedRep, PoseCriteria, PosePoint } from "../types";
import { AngleReturnFeedback } from "./angle-return-feedback";

export const angleReturnEngine = {
  createCounter: (criteria: PoseCriteria) => new RepetitionCycle(criteria),
  createFeedback: (criteria: PoseCriteria) => new AngleReturnFeedback(criteria),
  measure(points: PosePoint[], criteria: PoseCriteria, width: number, height: number) {
    return measurementAngle(points, criteria, width, height);
  },
  confidence(points: PosePoint[], criteria: PoseCriteria) {
    return Math.min(...criteria.landmarks.map(index => pointConfidence(points[index])));
  },
  validCriteria(criteria: PoseCriteria) {
    if (![criteria.start.min, criteria.start.max, criteria.correctPeak.min, criteria.correctPeak.max, criteria.departureMin, criteria.stableMs, criteria.maxGapMs, criteria.minVisibility, ...(criteria.returned ? [criteria.returned.min, criteria.returned.max] : [])].every(Number.isFinite)) return false;
    if (isKneeFlexion(criteria)) {
      if (criteria.start.min > criteria.start.max || criteria.correctPeak.min > criteria.correctPeak.max || (criteria.returned && criteria.returned.min > criteria.returned.max)) return false;
      criteria = { ...criteria, angleConvention: "included", start: reversedKneeRange(criteria.start), correctPeak: reversedKneeRange(criteria.correctPeak), departureMin: 180 - criteria.departureMin, ...(criteria.returned ? { returned: reversedKneeRange(criteria.returned) } : {}) };
    }
    if (criteria.stabilityGraceMs !== undefined && (!Number.isFinite(criteria.stabilityGraceMs) || criteria.stabilityGraceMs < 0 || criteria.stabilityGraceMs >= criteria.maxGapMs)) return false;
    if (criteria.stabilityEdgeTolerance !== undefined && (!Number.isFinite(criteria.stabilityEdgeTolerance) || criteria.stabilityEdgeTolerance < 0 || criteria.start.max + criteria.stabilityEdgeTolerance >= criteria.departureMin || (criteria.returned ?? criteria.start).max + criteria.stabilityEdgeTolerance >= criteria.departureMin)) return false;
    if (criteria.returned && (criteria.returned.min < 0 || criteria.returned.max > 180 || criteria.returned.min > criteria.returned.max || criteria.returned.max >= criteria.departureMin)) return false;
    return criteria.departureMin > criteria.start.max && criteria.start.min >= 0 && criteria.start.max < 180 && criteria.start.min <= criteria.start.max && criteria.correctPeak.min >= criteria.departureMin && criteria.correctPeak.max <= 180 && criteria.correctPeak.min <= criteria.correctPeak.max && criteria.stableMs > 0 && criteria.maxGapMs > criteria.stableMs && criteria.minVisibility > 0 && criteria.minVisibility <= 1;
  },
  complete(rep: CompletedRep, criteria: PoseCriteria) {
    const returned = criteria.returned ?? criteria.start;
    if (![rep.startAngle, rep.peakAngle, rep.endAngle, rep.confidence].every(Number.isFinite) || [rep.startAngle, rep.peakAngle, rep.endAngle].some(angle => angle < 0 || angle > 180)) return false;
    const departure = isKneeFlexion(criteria)
      ? rep.peakAngle <= criteria.departureMin && rep.peakAngle <= rep.startAngle && rep.peakAngle <= rep.endAngle
      : rep.peakAngle >= criteria.departureMin && rep.peakAngle >= rep.startAngle && rep.peakAngle >= rep.endAngle;
    return departure && rep.startAngle >= criteria.start.min && rep.startAngle <= criteria.start.max && rep.endAngle >= returned.min && rep.endAngle <= returned.max && rep.confidence >= criteria.minVisibility;
  },
  correct(rep: CompletedRep, criteria: PoseCriteria) {
    return rep.peakAngle >= criteria.correctPeak.min && rep.peakAngle <= criteria.correctPeak.max;
  },
};
