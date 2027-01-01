import { useState } from 'react';
import { Link } from 'react-router';
import { TodayGoals } from '@/calendar/TodayGoals';
import { CaptureFlow } from '@/capture/CaptureFlow';
import { TODAY_CAPTURE_ID } from '@/capture/CaptureShortcut';
import { Card, CardTitle, PageTitle } from '@/components/common';
import { usePendingCaptures } from '@/data/queries';
import { formatToday } from '@/lib/dates';
import { TodayIdea } from '@/skills/NextStep';
import { todayText } from '@/texts/app';
import { captureText } from '@/texts/capture';

export function TodayPage() {
  const [current, setCurrent] = useState<string | null>(null);
  return (
    <>
      <div>
        <p className="text-sm font-extrabold text-muted-foreground">{formatToday()}</p>
        <PageTitle className="mt-1">{todayText.greeting}</PageTitle>
      </div>
      <TodayIdea />
      <Card labelledBy="capture-title">
        <CaptureFlow
          idPrefix={TODAY_CAPTURE_ID}
          autoFocus
          showShortcut
          onCaptureChange={setCurrent}
          heading={(title) => <CardTitle id="capture-title">{title}</CardTitle>}
        />
      </Card>
      <PendingLink current={current} />
      <TodayGoals />
    </>
  );
}

/** A discreet link to "À ranger" while captures wait there (spec 7), besides the one in hand. */
function PendingLink({ current }: { current: string | null }) {
  const pending = usePendingCaptures();
  const count = (pending.data ?? []).filter((capture) => capture.id !== current).length;
  if (count === 0) return null;
  return (
    <Link
      to="/a-ranger"
      className="self-start text-[15px] font-extrabold text-info underline underline-offset-4 hover:text-[#b8d8ff]"
    >
      {captureText.pending(count)}
    </Link>
  );
}
