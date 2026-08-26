import {
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

import { OrgRole } from '@prisma/client';

/**
 * Password policy: length first (NIST 800-63B), plus a mild complexity floor.
 */
export class PasswordDto {
  @IsString()
  @MinLength(10, { message: 'Password must be at least 10 characters' })
  @MaxLength(128)
  @Matches(/[a-zA-Z]/, { message: 'Password must contain a letter' })
  @Matches(/[0-9]/, { message: 'Password must contain a digit' })
  password!: string;
}

export class RegisterDto extends PasswordDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  organizationName!: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  password!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  email!: string;
}

export class ResetPasswordDto extends PasswordDto {
  @IsString()
  token!: string;
}

export class VerifyEmailDto {
  @IsString()
  token!: string;
}

export class SwitchOrganizationDto {
  @IsString()
  organizationId!: string;
}

export class InvitationRequestDto {
  @IsEmail()
  email!: string;

  @IsEnum(OrgRole)
  @IsOptional()
  role?: OrgRole = OrgRole.EMPLOYEE as OrgRole;
}
