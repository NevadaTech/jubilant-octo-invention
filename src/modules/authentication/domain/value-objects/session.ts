import { ValueObject } from "@/shared/domain";

interface SessionProps {
  expiresAt: Date;
}

/**
 * The browser's view of an authenticated session. Both tokens live only in
 * HttpOnly cookies set by the BFF, so the client only knows when the access
 * token expires.
 */
export class Session extends ValueObject<SessionProps> {
  private constructor(props: SessionProps) {
    super(props);
  }

  static create(expiresAt: Date): Session {
    return new Session({ expiresAt });
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  isExpired(): boolean {
    return new Date() >= this.props.expiresAt;
  }

  isAboutToExpire(thresholdMs: number = 60000): boolean {
    const timeUntilExpiry = this.props.expiresAt.getTime() - Date.now();
    return timeUntilExpiry <= thresholdMs;
  }
}
