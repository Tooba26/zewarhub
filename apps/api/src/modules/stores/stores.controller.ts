import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  acceptInvitationSchema,
  createInvitationSchema,
  createStoreSchema,
  updateStoreSchema,
  type CreateInvitation,
  type CreateStore,
  type Invitation,
  type Member,
  type StoreSummary,
  type UpdateStore,
} from '@zewarhub/contracts';
import { z } from 'zod';
import {
  Authenticated,
  CurrentPrincipal,
  CurrentStore,
  RequirePermission,
  type Principal,
  type StoreAccess,
} from '../../platform/auth/access.decorators.js';
import { StoresService } from './stores.service.js';

const uuidParam = z.uuid();

@ApiTags('Stores')
@Controller({ path: 'stores', version: '1' })
export class StoresController {
  constructor(private readonly stores: StoresService) {}

  @Authenticated()
  @Get()
  @ApiOperation({ summary: 'Stores the signed-in user belongs to' })
  list(@CurrentPrincipal() principal: Principal): Promise<StoreSummary[]> {
    return this.stores.listMine(principal);
  }

  @Authenticated()
  @Post()
  @ApiOperation({ summary: 'Start a new store, as its owner. It begins as a draft.' })
  create(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: createStoreSchema }) body: CreateStore,
  ): Promise<StoreSummary> {
    return this.stores.create(principal, body);
  }

  @RequirePermission('store.read')
  @Get(':storeId')
  @ApiOperation({ summary: 'One store' })
  get(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<StoreSummary> {
    return this.stores.get(principal, access);
  }

  @RequirePermission('store.update')
  @Patch(':storeId')
  @ApiOperation({ summary: 'Rename a store' })
  update(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: updateStoreSchema }) body: UpdateStore,
  ): Promise<StoreSummary> {
    return this.stores.update(principal, access, body);
  }

  @RequirePermission('staff.read')
  @Get(':storeId/members')
  @ApiOperation({ summary: 'The store team' })
  members(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<Member[]> {
    return this.stores.members(principal, access);
  }

  @RequirePermission('staff.manage')
  @Delete(':storeId/members/:membershipId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove someone from the team' })
  async removeMember(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('membershipId', { schema: uuidParam }) membershipId: string,
  ): Promise<void> {
    await this.stores.removeMember(principal, access, membershipId);
  }

  @RequirePermission('staff.manage')
  @Get(':storeId/invitations')
  @ApiOperation({ summary: 'Pending invitations' })
  invitations(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
  ): Promise<Invitation[]> {
    return this.stores.invitations(principal, access);
  }

  @RequirePermission('staff.manage')
  @Post(':storeId/invitations')
  @ApiOperation({ summary: 'Invite someone to the team by email' })
  invite(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Body({ schema: createInvitationSchema }) body: CreateInvitation,
  ): Promise<Invitation> {
    return this.stores.invite(principal, access, body);
  }

  @RequirePermission('staff.manage')
  @Delete(':storeId/invitations/:invitationId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Cancel an invitation' })
  async revokeInvitation(
    @CurrentPrincipal() principal: Principal,
    @CurrentStore() access: StoreAccess,
    @Param('invitationId', { schema: uuidParam }) invitationId: string,
  ): Promise<void> {
    await this.stores.revokeInvitation(principal, access, invitationId);
  }
}

@ApiTags('Stores')
@Controller({ path: 'invitations', version: '1' })
export class InvitationsController {
  constructor(private readonly stores: StoresService) {}

  @Authenticated()
  @Post('accept')
  @HttpCode(200)
  @ApiOperation({ summary: 'Join a store from an invitation link' })
  accept(
    @CurrentPrincipal() principal: Principal,
    @Body({ schema: acceptInvitationSchema }) body: { token: string },
  ): Promise<StoreSummary> {
    return this.stores.acceptInvitation(principal, body.token);
  }
}
