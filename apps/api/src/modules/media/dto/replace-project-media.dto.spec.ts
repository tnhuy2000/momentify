import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ReplaceProjectMediaDto } from './replace-project-media.dto';

describe('ReplaceProjectMediaDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const parse = (body: unknown) =>
    pipe.transform(body, { type: 'body', metatype: ReplaceProjectMediaDto });

  it('accepts an empty array to detach all images', async () => {
    expect(await parse({ mediaIds: [] })).toMatchObject({ mediaIds: [] });
  });

  it('accepts 30 distinct IDs and preserves ordering', async () => {
    const mediaIds = Array.from({ length: 30 }, (_, i) => 'asset-' + i);
    const value = await parse({ mediaIds });
    expect(value).toBeInstanceOf(ReplaceProjectMediaDto);
    expect(value.mediaIds).toEqual(mediaIds);
  });

  const invalid: Array<[string, unknown]> = [
    ['missing IDs', {}],
    ['null', { mediaIds: null }],
    ['string', { mediaIds: 'asset-1' }],
    ['numbers', { mediaIds: [123] }],
    ['duplicates', { mediaIds: ['asset-1', 'asset-1'] }],
    [
      'more than 30',
      { mediaIds: Array.from({ length: 31 }, (_, i) => 'id-' + i) },
    ],
    ['path', { mediaIds: ['../asset-1'] }],
    ['URL', { mediaIds: ['https://example.com/file.webp'] }],
    ['blank', { mediaIds: [''] }],
    ['oversized ID', { mediaIds: ['a'.repeat(129)] }],
    ['injected userId', { mediaIds: [], userId: 'other-owner' }],
    ['injected projectId', { mediaIds: [], projectId: 'other-project' }],
    ['injected storageKey', { mediaIds: [], storageKey: 'other/key' }],
  ];
  it.each(invalid)('rejects %s', async (_label, body) => {
    await expect(parse(body)).rejects.toBeInstanceOf(BadRequestException);
  });
});
