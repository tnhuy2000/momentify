import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { QueryAdminMediaDto, QueryMediaDto } from './query-media.dto';

describe('Media query DTO validation', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  it('transforms numeric query values into a DTO', async () => {
    const result = await pipe.transform(
      { page: '2', limit: '10', library: 'archived' },
      { type: 'query', metatype: QueryMediaDto },
    );
    expect(result).toBeInstanceOf(QueryMediaDto);
    expect(result).toMatchObject({ page: 2, limit: 10, library: 'archived' });
  });

  it('rejects owner-supplied userId and storageKey', async () => {
    for (const query of [
      { userId: 'other' },
      { storageKey: 'users/other/images/file.webp' },
    ]) {
      await expect(
        pipe.transform(query, { type: 'query', metatype: QueryMediaDto }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('rejects unbounded paging and invalid library state', async () => {
    for (const query of [
      { limit: '1000' },
      { page: '0' },
      { library: 'invalid' },
    ]) {
      await expect(
        pipe.transform(query, { type: 'query', metatype: QueryMediaDto }),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('recognizes admin filters separately from owner filters', async () => {
    const result = await pipe.transform(
      { status: 'FAILED', userId: 'customer-1' },
      { type: 'query', metatype: QueryAdminMediaDto },
    );
    expect(result).toMatchObject({
      status: 'FAILED',
      userId: 'customer-1',
      page: 1,
      limit: 20,
    });
  });
});
