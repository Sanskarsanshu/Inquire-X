import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsIn(['en', 'hi'])
  preferredLanguage?: 'en' | 'hi';

  @IsOptional()
  @IsIn(['user', 'advocate'])
  portal?: 'user' | 'advocate';

  @IsBoolean()
  termsAccepted: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  privacyPolicyVersion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  officeCity?: string;

  @IsOptional()
  @IsString()
  @MaxLength(140)
  stateBarCouncil?: string;
}

export class LoginDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsIn(['user', 'advocate', 'admin'])
  portal?: 'user' | 'advocate' | 'admin';

  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: 'MFA code must be 6 digits.' })
  mfaCode?: string;
}

export class VerifyAdminMfaDto {
  @IsString()
  @MinLength(10)
  challengeToken: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'MFA code must be 6 digits.' })
  code: string;
}

export class ForgotPasswordDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsEmail()
  @MaxLength(255)
  email: string;
}

export class ResetPasswordDto {
  @IsString()
  @Length(16, 256)
  token: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword: string;
}

export class VerifyEmailDto {
  @IsString()
  @Length(16, 256)
  token: string;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  displayName?: string;

  @IsOptional()
  @IsIn(['en', 'hi'])
  preferredLanguage?: 'en' | 'hi';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  stateCode?: string;
}

export class DeactivateAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class DeleteAccountDto {
  @IsString()
  @MinLength(4)
  @MaxLength(32)
  confirmation: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
