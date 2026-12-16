import { describe, expect, it } from 'vitest';
import { savePromptTrigger } from '@/features/auth/SavePrompt';

describe('soft sign-in ask for guests', () => {
  const none = () => false;
  it('asks after the first win, and at 2 and 7 day streaks, once each', () => {
    expect(savePromptTrigger(true, 1, none)).toBe('win');
    expect(savePromptTrigger(false, 1, none)).toBeNull();
    expect(savePromptTrigger(false, 2, none)).toBe('streak2');
    expect(savePromptTrigger(true, 7, none)).toBe('streak7');
    expect(savePromptTrigger(true, 2, (t) => t === 'streak2' || t === 'win')).toBeNull();
  });
});
