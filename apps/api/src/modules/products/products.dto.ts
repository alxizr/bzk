import { ApiProperty } from '@nestjs/swagger';

import type {
  ProductCategoriesResponse,
  ProductCategory,
} from '@bzk/contracts';

export class ProductCategoryDto implements ProductCategory {
  @ApiProperty({ type: String, example: 'mens-shirts' })
  slug!: string;

  @ApiProperty({ type: String, example: 'Mens Shirts' })
  name!: string;

  @ApiProperty({
    type: String,
    example: 'https://dummyjson.com/products/category/mens-shirts',
  })
  url!: string;
}

export class ProductCategoriesResponseDto implements ProductCategoriesResponse {
  @ApiProperty({ type: [ProductCategoryDto] })
  categories!: ProductCategory[];
}
