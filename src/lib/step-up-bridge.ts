/**
 * Global Step-Up OTP bridge (QA-SEC-05).
 * Single choke-point connecting Axios 403 STEP_UP_REQUIRED responses to StepUpOtpModal.
 */

type StepUpHandler = () => Promise<string | null>;

let activeHandler: StepUpHandler | null = null;
let inFlightChallenge: Promise<string | null> | null = null;

export function registerStepUpHandler(handler: StepUpHandler): () => void {
  activeHandler = handler;
  return () => {
    if (activeHandler === handler) {
      activeHandler = null;
    }
  };
}

export function requestStepUpChallengeToken(): Promise<string | null> {
  if (!activeHandler) return Promise.resolve(null);
  if (!inFlightChallenge) {
    inFlightChallenge = activeHandler().finally(() => {
      inFlightChallenge = null;
    });
  }
  return inFlightChallenge;
}
