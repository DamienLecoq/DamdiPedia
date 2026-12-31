import { MEMORY_QUESTION_MAX, type MemoryMode } from '@damdipedia/shared';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useMemoryAsk, type MemoryAnswer } from '@/data/queries';

/** What the browser's history keeps of a question asked: its answer, once it is whole. */
interface Asked {
  asked: true;
  answer?: MemoryAnswer;
}

/**
 * What is typed on the search screen, asked to the Memory (spec 6.3). The answer has its own place
 * in the browser's history: the « back » of a phone leaves it for the results, and coming back
 * from one of its sources shows it again, without asking twice.
 */
export function usePageAsk(typed: string) {
  const memory = useMemoryAsk();
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = location;
  const question = typed.slice(0, MEMORY_QUESTION_MAX);
  const place = location.state as Asked | null;
  const asked = place?.asked === true;
  // The answer of another question, asked from another place of the history, is not this one's.
  const running = memory.state?.question === question ? memory.state : null;
  const whole = asked && !place.answer && running?.status === 'done' ? running : null;

  useEffect(() => {
    if (!whole) return;
    const kept: Asked = { asked: true, answer: whole };
    void navigate({ search }, { replace: true, state: kept });
  }, [whole, navigate, search]);

  function ask(mode: MemoryMode) {
    memory.ask(question, mode);
    const place: Asked = { asked: true };
    void navigate({ search }, { replace: asked, state: place });
  }

  return {
    answer: asked ? (place.answer ?? running) : null,
    ask,
    back: () => void navigate(-1),
  };
}
