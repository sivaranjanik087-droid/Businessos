import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AcceptInvitationDto {
  @IsString()
  @MinLength(16)
  token!: string;
}

export class UpdateOrganizationDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  @IsIn(['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD']) // keep tight
  currency?: string;
}
