/** Sound controls (the website keeps these in its top bar, which the Reddit post doesn't have). The theme follows the device. */
import { AudioControls } from '@/components/AudioControls';

export function Controls() {
  return (
    <div className="flex shrink-0 items-center [&_button]:!h-7 [&_button:first-child]:!w-7">
      <AudioControls />
    </div>
  );
}
