import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DemoOnGemApi } from '../api/demo';
import { demoApplication } from '../api/demoData';
import type { OnGemApi } from '../api/client';
import { ApiError } from '../api/errors';
import { captureStatus, safeCaptureUrl, submitOnceRecorded } from '../screens/Onboarding';
import { renderApp, chooseOption } from './render';

describe('onboarding (OG-030 R6)', () => {
  it('steps_to_submitted_AC_R6_1', async () => {
    const api = new DemoOnGemApi();
    renderApp('/onboarding', { api });
    await userEvent.type(await screen.findByTestId('owner-ssn-own_demo_dana'), '123456789');
    await userEvent.click(screen.getByTestId('owner-ssn-save-own_demo_dana'));
    expect(await screen.findAllByText('ID ending 6789', { selector: 'span' })).toHaveLength(2);
    expect(document.body.textContent).not.toContain('123456789');
    await userEvent.click(await screen.findByTestId('application-confirm'));
    for (const id of ['dsv_demo_esign', 'dsv_demo_terms']) {
      await userEvent.click(await screen.findByTestId(`disclosure-${id}`));
      await userEvent.click(await screen.findByTestId('disclosure-accept'));
    }
    await userEvent.click(await screen.findByTestId('application-submit'));
    expect(await screen.findByTestId('application-state')).not.toHaveTextContent('Ready for disclosures');
    const [app] = await api.applications();
    expect(['SUBMITTED', 'VERIFYING', 'MORE_INFO', 'IN_REVIEW']).toContain(app!.state);
  });
});

describe('ID document capture (G-111)', () => {
  const submitted = () => ({ ...demoApplication(), state: 'SUBMITTED' });

  it('captures in this browser through the bank page and follows the status to verified G_111_1', async () => {
    const api = new DemoOnGemApi({ application: submitted() });
    const start = api.startIdCapture;
    let sent: unknown[] = [];
    api.startIdCapture = async (...args) => {
      sent = args;
      return { ...(await start(...args)), captureUrl: 'https://capture.bank.example/s/abc' };
    };
    renderApp('/onboarding', { api });
    await chooseOption(await screen.findByTestId('id-capture-document'), 'PASSPORT');
    await userEvent.click(screen.getByTestId('id-capture-browser'));
    const link = await screen.findByTestId('id-capture-open');
    expect(link).toHaveAttribute('href', 'https://capture.bank.example/s/abc');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(sent).toEqual(['app_demo_northwind', 'PASSPORT', false]);
    expect(screen.getByTestId('id-capture-status')).toHaveTextContent('Waiting for your photos');
    await userEvent.click(screen.getByTestId('id-capture-check'));
    expect(await screen.findByText('Photos received. The bank is checking them.')).toBeInTheDocument();
    await userEvent.click(screen.getByTestId('id-capture-check'));
    expect(await screen.findByText('Your ID is verified')).toBeInTheDocument();
    expect(screen.queryByTestId('id-capture-browser')).not.toBeInTheDocument();
  });

  it('asks the bank to text the link G_111_2', async () => {
    const api = new DemoOnGemApi({ application: submitted() });
    renderApp('/onboarding', { api });
    await userEvent.click(await screen.findByTestId('id-capture-sms'));
    expect(await screen.findByTestId('id-capture-sms-sent')).toHaveTextContent('texting the link');
    expect(screen.queryByTestId('id-capture-open')).not.toBeInTheDocument();
    const [c] = await api.idCaptures('app_demo_northwind');
    expect(c).toMatchObject({ smsRequested: true, stage: 'WAITING', ownerId: 'own_demo_dana' });
  });

  it('never opens a capture address that is not https G_111_3', async () => {
    const api = new DemoOnGemApi({ application: submitted() });
    const start = api.startIdCapture;
    api.startIdCapture = async (...args) => ({
      ...(await start(...args)),
      captureUrl: 'javascript:alert(1)',
    });
    renderApp('/onboarding', { api });
    await userEvent.click(await screen.findByTestId('id-capture-browser'));
    expect(await screen.findByText(/capture address we cannot open/)).toBeInTheDocument();
    expect(screen.queryByTestId('id-capture-open')).not.toBeInTheDocument();
    expect(safeCaptureUrl('http://capture.bank.example')).toBeNull();
    expect(safeCaptureUrl('https://capture.bank.example/x')).toBe('https://capture.bank.example/x');
  });

  it('shows the latest session again and is not offered before the application is submitted G_111_4', async () => {
    const api = new DemoOnGemApi({ application: submitted() });
    await api.startIdCapture('app_demo_northwind', 'DRIVERS_LICENSE', true);
    renderApp('/onboarding', { api });
    expect(await screen.findByTestId('id-capture-status')).toHaveTextContent('Waiting for your photos');
    const rejected = captureStatus({
      id: 'c',
      ownerId: 'o',
      document: 'PASSPORT',
      stage: 'VERIFIED',
      kycStatus: 'REJECTED',
      smsRequested: false,
      createdAt: '',
      updatedAt: '',
      captureUrl: null,
    });
    expect(rejected).toEqual({ status: 'failure', text: 'The bank could not verify this ID' });
  });

  it('is not offered while the founder is still filling in the application G_111_5', async () => {
    const api = new DemoOnGemApi();
    renderApp('/onboarding', { api });
    await screen.findByTestId('owner-ssn-own_demo_dana');
    expect(screen.queryByTestId('id-capture-browser')).not.toBeInTheDocument();
    await expect(api.startIdCapture('app_demo_northwind', 'PASSPORT', false)).rejects.toMatchObject({
      code: 'invalid_state',
    });
  });
});

describe('requested documents (OG-109)', () => {
  const held = () => ({ ...demoApplication(), state: 'MORE_INFO' });
  const request = {
    id: 'docreq_demo_1',
    kind: 'FORMATION',
    ownerId: null,
    ownerName: null,
    message: 'The bank asked for this document.',
    state: 'OPEN' as const,
    requestedBy: 'BANK',
    documentId: null,
    at: '2026-12-01T10:00:00Z',
    closedAt: null,
  };
  const pdf = () => new File(['%PDF-1.4 demo'], 'articles.pdf', { type: 'application/pdf' });

  it('shows an open request and uploads the file for it OG_109_R8_1', async () => {
    const api = new DemoOnGemApi({ application: held() });
    let requests = [request];
    const sent: unknown[][] = [];
    api.applicationDocuments = async () => ({
      requests,
      documents: sent.length
        ? [
            {
              id: 'adoc_demo_1',
              kind: 'FORMATION',
              ownerId: null,
              requestId: request.id,
              name: 'articles.pdf',
              contentType: 'application/pdf',
              sizeBytes: 13,
              status: 'SENT_TO_BANK' as const,
              rejection: null,
              suppliedBy: 'FOUNDER',
              replaceable: false,
              at: '2026-12-01T10:01:00Z',
            },
          ]
        : [],
    });
    api.uploadApplicationDocument = async (...args) => {
      sent.push(args);
      requests = [{ ...request, state: 'FULFILLED' as const }] as never;
      return (await api.applicationDocuments('app_demo_northwind')).documents[0]!;
    };
    renderApp('/onboarding/documents', { api });
    expect(await screen.findByTestId('document-request-docreq_demo_1')).toHaveTextContent(
      'Company formation document',
    );
    await userEvent.upload(screen.getByTestId('document-request-docreq_demo_1-file'), pdf());
    await userEvent.click(screen.getByTestId('document-request-docreq_demo_1-send'));
    expect(await screen.findByTestId('document-received')).toBeInTheDocument();
    expect(sent[0]!.slice(0, 2)).toEqual(['app_demo_northwind', 'docreq_demo_1']);
    expect(await screen.findByTestId('document-status-adoc_demo_1')).toHaveTextContent('Sent to the bank');
    expect(screen.queryByTestId('document-request-docreq_demo_1')).not.toBeInTheDocument();
  });

  it('says in plain words why a file was refused, and asks for a file first OG_109_R8_2', async () => {
    const { ApiError } = await import('../api/errors');
    const api = new DemoOnGemApi({ application: held() });
    api.applicationDocuments = async () => ({ requests: [request], documents: [] });
    api.uploadApplicationDocument = async () => {
      throw new ApiError(422, 'document_encrypted', 'The PDF is encrypted or password protected.');
    };
    renderApp('/onboarding', { api });
    await userEvent.click(await screen.findByTestId('document-request-docreq_demo_1-send'));
    expect(await screen.findByTestId('document-request-docreq_demo_1-error')).toHaveTextContent(
      'Choose a file first',
    );
    await userEvent.upload(screen.getByTestId('document-request-docreq_demo_1-file'), pdf());
    await userEvent.click(screen.getByTestId('document-request-docreq_demo_1-send'));
    expect(await screen.findByTestId('document-request-docreq_demo_1-error')).toHaveTextContent(
      'password protected',
    );
    // The ID photo capture is still there beside it.
    expect(screen.getByTestId('id-capture-browser')).toBeInTheDocument();
  });
});

describe('submit waits for the bank to record the acceptances', () => {
  const lines = (recorded: boolean) =>
    [{ versionId: 'dsv_1', type: 'E_SIGN', version: '1', title: 'E-Sign', sha256: 'x', subject: 'PERSON', acknowledged: true, recorded }];

  it('a submit refused while the accepted disclosures are still being recorded is sent again once they are SUBMIT_RECORDED_1', async () => {
    let submits = 0;
    let reads = 0;
    const api = {
      submitApplication: async () => {
        submits += 1;
        if (submits === 1) throw new ApiError(409, 'disclosure_not_accepted', 'Accept these disclosures first: E_SIGN.');
        return { id: 'app_1', state: 'SUBMITTED' };
      },
      requiredDisclosures: async () => lines(++reads > 2),
    } as unknown as OnGemApi;
    await expect(submitOnceRecorded(api, 'app_1', 1)).resolves.toMatchObject({ state: 'SUBMITTED' });
    expect(submits).toBe(2);
  });

  it('a disclosure the founder has not accepted is still refused SUBMIT_RECORDED_2', async () => {
    let submits = 0;
    const api = {
      submitApplication: async () => {
        submits += 1;
        throw new ApiError(409, 'disclosure_not_accepted', 'Accept these disclosures first: E_SIGN.');
      },
      requiredDisclosures: async () => [{ ...lines(false)[0], acknowledged: false }],
    } as unknown as OnGemApi;
    await expect(submitOnceRecorded(api, 'app_1', 1)).rejects.toMatchObject({ code: 'disclosure_not_accepted' });
    expect(submits).toBe(1);
  });
});
