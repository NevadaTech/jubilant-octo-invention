import { User } from "@/modules/authentication/domain/entities/user";
import { Session } from "@/modules/authentication/domain/value-objects/session";
import type {
  RequestPasswordResetDto,
  RequestPasswordResetResponseDto,
  VerifyOtpDto,
  VerifyOtpResponseDto,
  ResetPasswordDto,
  ResetPasswordResponseDto,
} from "@/modules/authentication/application/dto/password-reset.dto";

export interface LoginCredentials {
  organizationSlug: string;
  email: string;
  password: string;
}

export interface AuthRepositoryPort {
  login(
    credentials: LoginCredentials,
  ): Promise<{ user: User; session: Session }>;
  logout(): Promise<void>;
  getCurrentUser(): Promise<User | null>;
  /** Refreshes through the BFF; the refresh token never reaches the browser. */
  refreshToken(): Promise<Session>;
  requestPasswordReset(
    data: RequestPasswordResetDto,
  ): Promise<RequestPasswordResetResponseDto>;
  verifyOtp(data: VerifyOtpDto): Promise<VerifyOtpResponseDto>;
  resetPassword(data: ResetPasswordDto): Promise<ResetPasswordResponseDto>;
}
