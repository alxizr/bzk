import { Inject, Injectable } from '@nestjs/common';

import type { ProductCategory } from '@bzk/contracts';

import {
  createDummyJsonClient,
  type DummyJsonClient,
} from '../../infrastructure/dummyjson/index.js';
import { APP_CONFIG, type AppConfig } from '../../common/index.js';

// 5s matches the timeout AiService already uses for its own DummyJSON
// client (E4-T8) -- bounds the worst case for a hung upstream.
const DUMMYJSON_TIMEOUT_MS = 5000;

// A second, independent DummyJsonClient instance (AiService constructs its
// own the same way, see ai.service.ts) -- not shared/injected across
// modules, deliberately: this keeps the two modules fully isolated so
// changes to one can never accidentally affect the other.
@Injectable()
export class ProductsService {
  private readonly catalog: DummyJsonClient;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.catalog = createDummyJsonClient({
      baseUrl: config.dummyjsonBaseUrl,
      timeoutMs: DUMMYJSON_TIMEOUT_MS,
    });
  }

  async getCategories(): Promise<ProductCategory[]> {
    return this.catalog.getCategories();
  }
}
