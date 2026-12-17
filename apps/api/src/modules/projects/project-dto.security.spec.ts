import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { QueryProjectsDto } from './dto/query-projects.dto';
import { ProjectSlugDto } from './dto/project-slug.dto';

/** Unit-test the real DTO classes using Nest's ValidationPipe, no HTTP server. */
describe('Project DTO boundary', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  it('accepts allowed update fields', async () => {
    const value = await pipe.transform(
      { name: 'Thiệp cưới mới', data: { brideName: 'Linh' } },
      {
        type: 'body',
        metatype: UpdateProjectDto,
      },
    );
    expect(value).toMatchObject({
      name: 'Thiệp cưới mới',
      data: { brideName: 'Linh' },
    });
  });

  it.each([
    'userId',
    'status',
    'slug',
    'publishedAt',
    'expiresAt',
    'themeVersionId',
    'price',
    'role',
  ])('rejects update field %s', async (key) => {
    await expect(
      pipe.transform(
        { name: 'Thiệp cưới mới', [key]: 'forbidden' },
        {
          type: 'body',
          metatype: UpdateProjectDto,
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    'userId',
    'status',
    'slug',
    'publishedAt',
    'expiresAt',
    'themeVersionId',
    'price',
    'role',
  ])('rejects create field %s', async (key) => {
    await expect(
      pipe.transform(
        {
          name: 'Thiệp cưới mới',
          themeId: 'ck12345678901234567890123',
          [key]: 'forbidden',
        },
        {
          type: 'body',
          metatype: CreateProjectDto,
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects owner selection through query DTO', async () => {
    await expect(
      pipe.transform(
        { page: '1', limit: '10', userId: 'other-user' },
        {
          type: 'query',
          metatype: QueryProjectsDto,
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('allows only slug in slug DTO', async () => {
    await expect(
      pipe.transform(
        { slug: 'minh-va-linh' },
        {
          type: 'body',
          metatype: ProjectSlugDto,
        },
      ),
    ).resolves.toMatchObject({ slug: 'minh-va-linh' });
    await expect(
      pipe.transform(
        { slug: 'minh-va-linh', status: 'PUBLISHED' },
        {
          type: 'body',
          metatype: ProjectSlugDto,
        },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
