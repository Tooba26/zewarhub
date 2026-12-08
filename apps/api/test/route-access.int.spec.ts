import { RequestMethod, type Type } from '@nestjs/common';
import { DiscoveryModule, DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  IS_AUTHENTICATED_KEY,
  IS_PUBLIC_KEY,
  PERMISSION_KEY,
  PLATFORM_ROLE_KEY,
} from '../src/platform/auth/access.decorators.js';
import { createTestApp } from './helpers.js';

/**
 * Security gate: every route must declare who may call it. Public routes are also listed here, so
 * making a route public is a visible, reviewed change.
 */
const EXPECTED_PUBLIC_ROUTES = new Set([
  'HealthController.live',
  'HealthController.ready',
  'MetaController.get',
  // Better Auth applies its own session, origin and rate-limit rules to each endpoint.
  'AuthController.handle',
  // Approved stores are public, and anyone may report one (rate-limited, with a CAPTCHA).
  'PublicStoresController.get',
  'PublicStoresController.report',
  // Public store and product pages show only approved stores and published products; enquiries
  // are rate-limited, with a CAPTCHA.
  'StorefrontController.store',
  'StorefrontController.products',
  'StorefrontController.product',
  'StorefrontController.enquire',
  // The buyer home page: IDs from a narrow function, cards read in each store's public scope.
  'MarketplaceController.feed',
  // Outfit matching works with or without an account. Each route reaches only the caller's own
  // outfit: by session, or by the key a browser holds (row-level security checks both). Starting
  // one is limited per day and needs a CAPTCHA without an account.
  'OutfitsController.create',
  'OutfitsController.uploaded',
  'OutfitsController.get',
  'OutfitsController.confirm',
  'OutfitsController.remove',
]);

describe('route access declarations', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ imports: [DiscoveryModule] });
  });

  afterAll(async () => {
    await app.close();
  });

  function allRoutes() {
    const discovery = app.get(DiscoveryService, { strict: false });
    const scanner = new MetadataScanner();
    const reflector = new Reflector();
    const routes: { name: string; isPublic: boolean; declared: boolean }[] = [];

    for (const wrapper of discovery.getControllers()) {
      const controller = wrapper.metatype as Type | undefined;
      if (!controller) continue;
      for (const method of scanner.getAllMethodNames(controller.prototype as object)) {
        const handler = (controller.prototype as Record<string, unknown>)[method] as () => void;
        const isRoute =
          Reflect.getMetadata(PATH_METADATA, handler) !== undefined &&
          (Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined) !==
            undefined;
        if (!isRoute) continue;
        const isPublic =
          reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [handler, controller]) ===
          true;
        const declared = [
          IS_PUBLIC_KEY,
          IS_AUTHENTICATED_KEY,
          PERMISSION_KEY,
          PLATFORM_ROLE_KEY,
        ].some(
          (key) => reflector.getAllAndOverride<unknown>(key, [handler, controller]) !== undefined,
        );
        routes.push({ name: `${controller.name}.${method}`, isPublic, declared });
      }
    }
    return routes;
  }

  it('finds the routes it is checking', () => {
    expect(allRoutes().length).toBeGreaterThanOrEqual(EXPECTED_PUBLIC_ROUTES.size);
  });

  it('allows only the reviewed list of public routes', () => {
    const actual = allRoutes()
      .filter((route) => route.isPublic)
      .map((route) => route.name)
      .sort();
    expect(actual).toEqual([...EXPECTED_PUBLIC_ROUTES].sort());
  });

  it('gives every route an explicit access declaration', () => {
    const undeclared = allRoutes()
      .filter((route) => !route.declared)
      .map((route) => route.name);
    expect(undeclared).toEqual([]);
  });
});
