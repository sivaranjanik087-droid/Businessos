import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { TenantContext } from '../tenancy/tenant-context';
import type { InvitationRequestDto } from '../auth/dto/auth.dto';
import { AcceptInvitationDto, UpdateOrganizationDto } from './dto/organizations.dto';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  /** Active organization summary for the signed-in member. */
  @Get('me')
  activeOrganization(@CurrentUser() ctx: TenantContext) {
    return this.orgs.getActive(ctx.organizationId);
  }

  /** Update organization settings (OWNER only). */
  @Roles('OWNER')
  @Patch('me')
  updateOrganization(
    @Body() dto: UpdateOrganizationDto,
    @CurrentUser() ctx: TenantContext,
  ) {
    return this.orgs.updateOrganization(dto, ctx.organizationId);
  }

  @Roles('OWNER', 'ADMIN')
  @Get('members')
  members() {
    return this.orgs.listMembers();
  }

  /** Accept an invitation addressed to the current user's email. */
  @HttpCode(200)
  @Post('invitations/accept')
  acceptInvitation(
    @Body() dto: AcceptInvitationDto,
    @CurrentUser() ctx: TenantContext,
  ) {
    return this.orgs.acceptInvitation(dto, ctx);
  }

  @Roles('OWNER', 'ADMIN')
  @Get('invitations')
  invitations() {
    return this.orgs.listInvitations();
  }

  @Roles('OWNER', 'ADMIN')
  @HttpCode(201)
  @Post('invitations')
  invite(@Body() dto: InvitationRequestDto, @CurrentUser() ctx: TenantContext) {
    return this.orgs.invite(dto, ctx);
  }

  @Roles('OWNER', 'ADMIN')
  @Delete('invitations/:id')
  revokeInvitation(@Param('id') id: string) {
    return this.orgs.revokeInvitation(id);
  }
}
