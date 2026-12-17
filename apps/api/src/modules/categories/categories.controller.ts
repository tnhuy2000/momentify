
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { QueryCategoriesDto } from './dto/query-categories.dto';
import { UpdateCategoryStatusDto } from './dto/update-category-status.dto';

@Controller('categories')
export class CategoriesController {
  constructor(
    private readonly categoriesService: CategoriesService,
  ) {}

  // GET /api/v1/categories
  @Get()
  findPublic(@Query() query: QueryCategoriesDto) {
    return this.categoriesService.findPublic(query);
  }

  // GET /api/v1/categories/admin
  @Get('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    UserRole.ADMIN,
    UserRole.SUPER_ADMIN,
    UserRole.CONTENT_MANAGER,
  )
  findAllAdmin(@Query() query: QueryCategoriesDto) {
    return this.categoriesService.findAllAdmin(query);
  }

  // GET /api/v1/categories/:slug
  @Get(':slug')
  findPublicBySlug(@Param('slug') slug: string) {
    return this.categoriesService.findPublicBySlug(slug);
  }

  // POST /api/v1/categories
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    UserRole.ADMIN,
    UserRole.SUPER_ADMIN,
    UserRole.CONTENT_MANAGER,
  )
  create(@Body() dto: CreateCategoryDto) {
    return this.categoriesService.create(dto);
  }

  // PATCH /api/v1/categories/:id
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    UserRole.ADMIN,
    UserRole.SUPER_ADMIN,
    UserRole.CONTENT_MANAGER,
  )
  update(
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.update(id, dto);
  }

  // PATCH /api/v1/categories/:id/status
  @Patch(':id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    UserRole.ADMIN,
    UserRole.SUPER_ADMIN,
    UserRole.CONTENT_MANAGER,
  )
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateCategoryStatusDto,
  ) {
    return this.categoriesService.updateStatus(
      id,
      dto.status,
    );
  }

  // DELETE /api/v1/categories/:id
  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(
    UserRole.ADMIN,
    UserRole.SUPER_ADMIN,
  )
  remove(@Param('id') id: string) {
    return this.categoriesService.remove(id);
  }
}
