export type DoctorNotification = {
  id: number;
  patientId: number;
  title: string;
  body: string;
  createdAt: string;
  href: string;
  unread: boolean;
};
export type NotificationInbox = { items: DoctorNotification[]; unread: number; throughId: number };
