// Keep MEETING as the stored value for legacy in-person appointments.
export const APPOINTMENT_TYPE_KEYS = ["CALL", "MEETING", "ZOOM", "VR"] as const;
export type AppointmentKind = typeof APPOINTMENT_TYPE_KEYS[number];
export const APPOINTMENT_TYPES = [
  { value: "CALL", label: "Call" },
  { value: "MEETING", label: "In person" },
  { value: "ZOOM", label: "Zoom" },
  { value: "VR", label: "VR" },
] as const;
export function appointmentTypeLabel(type: string) {
  return APPOINTMENT_TYPES.find(option => option.value === type)?.label || type;
}
