export const CAPTCHA = Symbol('CAPTCHA');

/** Answers whether a form token came from a person. A failure to reach the provider is a "no". */
export interface CaptchaVerifier {
  verify(token: string, ip: string | undefined): Promise<boolean>;
}

/** Development only, and refused in production: the form's check box sends this token. */
export const MOCK_CAPTCHA_TOKEN = 'mock-pass';

export class MockCaptcha implements CaptchaVerifier {
  verify(token: string): Promise<boolean> {
    return Promise.resolve(token === MOCK_CAPTCHA_TOKEN);
  }
}

/** Cloudflare Turnstile's server-side check. Needs TURNSTILE_SECRET_KEY. */
export class TurnstileCaptcha implements CaptchaVerifier {
  constructor(private readonly secret: string) {}

  async verify(token: string, ip: string | undefined): Promise<boolean> {
    try {
      const body = new URLSearchParams({ secret: this.secret, response: token });
      if (ip) body.set('remoteip', ip);
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(5000),
      });
      const result = (await response.json()) as { success?: boolean };
      return result.success === true;
    } catch {
      return false;
    }
  }
}
