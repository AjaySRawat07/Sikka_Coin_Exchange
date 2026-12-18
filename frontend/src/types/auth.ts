export type UserStatus = "ACTIVE" | "SUSPENDED" | "PENDING_VERIFICATION" | "CLOSED";

export interface UserDTO {
  id: string;
  email: string;
  username: string | null;
  status: UserStatus;
  createdAt: string;
}

export interface AuthSessionData {
  user: UserDTO;
  accessToken: string;
}

export interface MeData {
  user: UserDTO;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  username?: string;
}

export interface EmailHealthDTO {
  provider: "NODEMAILER_SMTP" | "NODEMAILER_ETHEREAL";
  mode: "live" | "ethereal" | "test" | "disabled";
  configured: boolean;
  host: string | null;
  port: number;
  secure: boolean;
  fromConfigured: boolean;
}
