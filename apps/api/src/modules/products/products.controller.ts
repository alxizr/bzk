import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { ProductCategoriesResponse } from '@bzk/contracts';

import { ProductCategoriesResponseDto } from './products.dto.js';
import { ProductsService } from './products.service.js';

@Controller('products')
@ApiTags('products')
export class ProductsController {
  constructor(
    @Inject(ProductsService) private readonly productsService: ProductsService,
  ) {}

  // Frontend redesign, StarterPrompts (docs/design/frontend-redesign-spec.md
  // SS3.5): the real, grounded DummyJSON category list, so empty-state
  // starter prompts name categories that actually exist -- the server
  // already fetches this same list for prompt grounding
  // (AiService.getCategorySlugs), this is a separate, independent client
  // instance so the two modules stay fully isolated (see
  // ProductsService's constructor comment).
  @Get('categories')
  @ApiOperation({ summary: 'List real DummyJSON product categories' })
  @ApiOkResponse({ type: ProductCategoriesResponseDto })
  async getCategories(): Promise<ProductCategoriesResponse> {
    const categories = await this.productsService.getCategories();
    return { categories };
  }
}
