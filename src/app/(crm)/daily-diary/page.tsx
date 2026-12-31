import { DailyDiarySection } from "../notes/DailyDiarySection";

export const instant = false;

export default function DailyDiaryPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <DailyDiarySection />
    </div>
  );
}
