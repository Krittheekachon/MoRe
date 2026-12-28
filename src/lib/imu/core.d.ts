export type SixAxisReading = {
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
};

export type ImuSensorSlot = {
  id: string;
  placement: string;
};

export type ImuFrame = {
  tsMs: number;
  sensors: Record<string, SixAxisReading>;
};

export type StoredImuFrame = ImuFrame & {
  seq: number;
  receivedAtMs: number;
};

export type PiHelloMessage = {
  type: "hello";
  protocolVersion: 1;
  deviceId: string;
  sampleRateHz: number | null;
  sensors: ImuSensorSlot[];
  token?: string;
};

export type PiBatchMessage = {
  type: "imu_batch";
  deviceId: string;
  seq: number;
  frames: ImuFrame[];
};

export type PiPingMessage = {
  type: "ping";
  tsMs?: number;
};

export type PiInboundMessage = PiHelloMessage | PiBatchMessage | PiPingMessage;

export type LiveDeviceSummary = {
  deviceCode: string;
  connected: boolean;
  connectedAtMs: number | null;
  lastFrameAtMs: number | null;
  sampleRateHz: number | null;
  measuredHz: number;
  sensors: ImuSensorSlot[];
  activeRecordingId: number | null;
  activeRecordingFrames: number;
  droppedFrames: number;
  lastSeq: number | null;
};

export type StreamTicketPayload = {
  sub: number | null;
  role: string;
  deviceCode: string | null;
  exp: number;
};

declare module "./protocol-core.mjs" {
  export const IMU_PROTOCOL_VERSION: 1;
  export const IMU_MAX_SENSORS: number;
  export const IMU_DEFAULT_SENSOR_IDS: string[];
  export const IMU_MAX_FRAMES_PER_BATCH: number;
  export const IMU_MAX_MESSAGE_BYTES: number;
  export const IMU_ACCEL_ABS_MAX: number;
  export const IMU_GYRO_ABS_MAX: number;
  export function isPlainObject(value: unknown): value is Record<string, unknown>;
  export function isValidDeviceCode(value: unknown): value is string;
  export function isValidSensorId(value: unknown): value is string;
  export function defaultSensorMap(): ImuSensorSlot[];
  export function validateSensorMap(
    input: unknown,
  ): { ok: true; sensors: ImuSensorSlot[] } | { ok: false; error: string };
  export function validateSixAxisReading(
    raw: unknown,
  ): { ok: true; reading: SixAxisReading } | { ok: false; error: string };
  export function validatePiMessage(
    rawInput: unknown,
  ): { ok: true; message: PiInboundMessage } | { ok: false; code: string; error: string };
}

declare module "./ticket-core.mjs" {
  export function sha256Hex(value: string): string;
  export function generateDeviceToken(): string;
  export function constantTimeEqual(a: string, b: string): boolean;
  export function resolveTicketSecret(env?: NodeJS.ProcessEnv): string;
  export function resolveInternalSecret(env?: NodeJS.ProcessEnv): string;
  export function signStreamTicket(
    payload: { sub: number | null; role: string; deviceCode?: string | null },
    secret: string,
    ttlMs?: number,
    nowMs?: number,
  ): string;
  export function verifyStreamTicket(
    token: string,
    secret: string,
    nowMs?: number,
  ): { ok: true; payload: StreamTicketPayload } | { ok: false; reason: string };
}
