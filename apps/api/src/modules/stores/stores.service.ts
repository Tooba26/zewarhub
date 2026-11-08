import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type {
  CreateInvitation,
  CreateStore,
  Invitation,
  Member,
  StoreSummary,
  UpdateStore,
} from '@zewarhub/contracts';
import type { Principal, StoreAccess } from '../../platform/auth/access.decorators.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import { InjectEnv } from '../../platform/config/config.module.js';
import type { Env } from '../../platform/config/env.js';
import { AppException } from '../../platform/errors/app.exception.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { TenantDb } from '../../platform/tenancy/tenant-db.js';

const MAX_OWNED_STORES = 3;
const INVITATION_DAYS = 7;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class StoresService {
  constructor(
    private readonly tenantDb: TenantDb,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @InjectEnv() private readonly env: Env,
  ) {}

  async listMine(principal: Principal): Promise<StoreSummary[]> {
    const memberships = await this.tenantDb.run({ userId: principal.userId }, (tx) =>
      tx.storeMembership.findMany({
        where: { userId: principal.userId },
        include: { store: true },
        orderBy: { createdAt: 'asc' },
      }),
    );
    return memberships.map(({ store, role }) => ({
      id: store.id,
      name: store.name,
      storeType: store.storeType,
      status: store.status,
      role,
    }));
  }

  async create(principal: Principal, input: CreateStore): Promise<StoreSummary> {
    return this.tenantDb.run({ userId: principal.userId }, async (tx) => {
      const owned = await tx.storeMembership.count({
        where: { userId: principal.userId, role: 'OWNER' },
      });
      if (owned >= MAX_OWNED_STORES) {
        throw new AppException(
          'CONFLICT',
          409,
          'Store limit reached',
          `One account can own up to ${String(MAX_OWNED_STORES)} stores.`,
        );
      }
      // Row-level security also checks the row an insert returns, so the transaction must already
      // be scoped to the new store. The database still generates the UUIDv7.
      const [{ id }] = await tx.$queryRaw<[{ id: string }]>`SELECT uuidv7()::text AS id`;
      await this.tenantDb.enterStore(tx, id);
      const store = await tx.store.create({
        data: { id, name: input.name, storeType: input.storeType, createdBy: principal.userId },
      });
      await tx.storeMembership.create({
        data: { storeId: store.id, userId: principal.userId, role: 'OWNER' },
      });
      await this.audit.record(
        {
          action: 'store.created',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId: store.id, storeType: store.storeType },
        },
        tx,
      );
      return {
        id: store.id,
        name: store.name,
        storeType: store.storeType,
        status: store.status,
        role: 'OWNER',
      };
    });
  }

  async get(principal: Principal, access: StoreAccess): Promise<StoreSummary> {
    const store = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) => tx.store.findUniqueOrThrow({ where: { id: access.storeId } }),
    );
    return {
      id: store.id,
      name: store.name,
      storeType: store.storeType,
      status: store.status,
      role: access.role,
    };
  }

  async update(principal: Principal, access: StoreAccess, input: UpdateStore) {
    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const store = await tx.store.update({
        where: { id: access.storeId },
        data: { name: input.name },
      });
      await this.audit.record(
        {
          action: 'store.updated',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId: store.id, field: 'name' },
        },
        tx,
      );
      return {
        id: store.id,
        name: store.name,
        storeType: store.storeType,
        status: store.status,
        role: access.role,
      };
    });
  }

  async members(principal: Principal, access: StoreAccess): Promise<Member[]> {
    const rows = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.storeMembership.findMany({
          where: { storeId: access.storeId },
          include: { user: { select: { name: true, email: true } } },
          orderBy: { createdAt: 'asc' },
        }),
    );
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      name: row.user.name,
      email: row.user.email,
      role: row.role,
      joinedAt: row.createdAt.toISOString(),
    }));
  }

  async removeMember(principal: Principal, access: StoreAccess, membershipId: string) {
    await this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const membership = await tx.storeMembership.findFirst({
        where: { id: membershipId, storeId: access.storeId },
      });
      if (!membership) throw new AppException('NOT_FOUND', 404, 'Not found');
      if (membership.role === 'OWNER') {
        throw new AppException(
          'CONFLICT',
          409,
          'Owners cannot be removed',
          'An owner can only leave after ownership moves to someone else.',
        );
      }
      await tx.storeMembership.delete({ where: { id: membership.id } });
      await this.audit.record(
        {
          action: 'store.member_removed',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: {
            storeId: access.storeId,
            memberUserId: membership.userId,
            role: membership.role,
          },
        },
        tx,
      );
    });
  }

  async invitations(principal: Principal, access: StoreAccess): Promise<Invitation[]> {
    const rows = await this.tenantDb.run(
      { userId: principal.userId, storeId: access.storeId },
      (tx) =>
        tx.staffInvitation.findMany({
          where: {
            storeId: access.storeId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
    return rows.map((row) => ({
      id: row.id,
      email: row.email,
      role: row.role,
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  async invite(
    principal: Principal,
    access: StoreAccess,
    input: CreateInvitation,
  ): Promise<Invitation> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + INVITATION_DAYS * 24 * 60 * 60 * 1000);

    return this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const store = await tx.store.findUniqueOrThrow({ where: { id: access.storeId } });
      const existing = await tx.storeMembership.findFirst({
        where: { storeId: access.storeId, user: { email: input.email } },
      });
      if (existing) {
        throw new AppException(
          'CONFLICT',
          409,
          'Already a member',
          'This person is already on the team.',
        );
      }
      // A new invitation replaces any earlier one, so only the latest link works.
      await tx.staffInvitation.updateMany({
        where: { storeId: access.storeId, email: input.email, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      const invitation = await tx.staffInvitation.create({
        data: {
          storeId: access.storeId,
          email: input.email,
          role: input.role,
          tokenHash: hashToken(token),
          invitedBy: principal.userId,
          expiresAt,
        },
      });
      const url = new URL(`/${principal.locale}/invitation`, this.env.WEB_ORIGIN);
      url.searchParams.set('token', token);
      await this.outbox.enqueue(tx, 'store.staff-invitation', {
        to: input.email,
        storeName: store.name,
        inviterName: principal.name,
        role: input.role,
        locale: principal.locale,
        url: url.toString(),
      });
      await this.audit.record(
        {
          action: 'store.invitation_sent',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId: access.storeId, email: input.email, role: input.role },
        },
        tx,
      );
      return {
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt.toISOString(),
      };
    });
  }

  async revokeInvitation(principal: Principal, access: StoreAccess, invitationId: string) {
    await this.tenantDb.run({ userId: principal.userId, storeId: access.storeId }, async (tx) => {
      const { count } = await tx.staffInvitation.updateMany({
        where: { id: invitationId, storeId: access.storeId, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (count === 0) throw new AppException('NOT_FOUND', 404, 'Not found');
      await this.audit.record(
        {
          action: 'store.invitation_revoked',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId: access.storeId, invitationId },
        },
        tx,
      );
    });
  }

  async acceptInvitation(principal: Principal, token: string): Promise<StoreSummary> {
    const tokenHash = hashToken(token);
    return this.tenantDb.run({ userId: principal.userId }, async (tx) => {
      const rows = await tx.$queryRaw<{ store_id: string | null }[]>`
        SELECT app_invitation_store(${tokenHash}) AS store_id`;
      const storeId = rows[0]?.store_id;
      // Expired, revoked, used and made-up tokens all get the same answer.
      if (!storeId) throw new AppException('NOT_FOUND', 404, 'Invitation not found or expired');

      await this.tenantDb.enterStore(tx, storeId);
      const invitation = await tx.staffInvitation.findUniqueOrThrow({ where: { tokenHash } });
      if (invitation.email.toLowerCase() !== principal.email.toLowerCase()) {
        await this.audit.record(
          {
            action: 'store.invitation_wrong_account',
            outcome: 'failure',
            actorUserId: principal.userId,
            metadata: { storeId },
          },
          tx,
        );
        throw new AppException(
          'FORBIDDEN',
          403,
          'Wrong account',
          'This invitation was sent to a different email address. Sign in with that address.',
        );
      }

      const member = await tx.storeMembership.findUnique({
        where: { storeId_userId: { storeId, userId: principal.userId } },
      });
      if (!member) {
        await tx.storeMembership.create({
          data: { storeId, userId: principal.userId, role: invitation.role },
        });
      }
      await tx.staffInvitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() },
      });
      await this.audit.record(
        {
          action: 'store.invitation_accepted',
          outcome: 'success',
          actorUserId: principal.userId,
          metadata: { storeId, role: invitation.role },
        },
        tx,
      );
      const store = await tx.store.findUniqueOrThrow({ where: { id: storeId } });
      return {
        id: store.id,
        name: store.name,
        storeType: store.storeType,
        status: store.status,
        role: member?.role ?? invitation.role,
      };
    });
  }
}
