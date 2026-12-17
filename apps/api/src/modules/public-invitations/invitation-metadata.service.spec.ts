import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { InvitationMetadataService } from './invitation-metadata.service';
import type { PublicInvitationsService } from './public-invitations.service';

describe('InvitationMetadataService', () => {
  const invitations = { getRenderBySlug: jest.fn() };
  const config = { get: jest.fn() };
  const service = new InvitationMetadataService(
    invitations as unknown as PublicInvitationsService,
    config as unknown as ConfigService,
  );
  const slug = 'minh-va-linh';
  beforeEach(() => {
    jest.resetAllMocks();
    invitations.getRenderBySlug.mockResolvedValue({
      slug,
      available: true,
      themeVersion: { version: 1 },
      schema: {
        schemaVersion: 1,
        sections: [{ id: 'hero', type: 'wedding-hero' }],
      },
      styles: {},
      data: { groomName: 'Minh', brideName: 'Linh' },
    });
    config.get.mockImplementation(
      (key: string) =>
        (
          ({
            PUBLIC_INVITATION_ORIGIN: 'https://momentify.example',
            NODE_ENV: 'production',
          }) as Record<string, string>
        )[key],
    );
  });

  it('reuses exactly one availability/render lookup and a trusted canonical origin', async () => {
    await expect(service.getBySlug(slug)).resolves.toMatchObject({
      canonicalUrl: 'https://momentify.example/i/' + slug,
      title: 'Minh & Linh – Thiệp cưới',
    });
    expect(invitations.getRenderBySlug).toHaveBeenCalledTimes(1);
    expect(invitations.getRenderBySlug).toHaveBeenCalledWith(slug);
  });

  it('keeps unavailable invitations as 404', async () => {
    invitations.getRenderBySlug.mockRejectedValue(new NotFoundException());
    await expect(service.getBySlug(slug)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(config.get).not.toHaveBeenCalled();
  });

  it('propagates real server failures', async () => {
    const error = new Error('DB unavailable');
    invitations.getRenderBySlug.mockRejectedValue(error);
    await expect(service.getBySlug(slug)).rejects.toBe(error);
  });

  it('rejects missing canonical origin rather than guessing it', async () => {
    config.get.mockReturnValue(undefined);
    await expect(service.getBySlug(slug)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});
