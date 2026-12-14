import { StrictMode, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { EmptyState, ErrorBoundary } from '../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  Select,
  Skeleton,
  Spinner,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  ToastProvider,
  useToast,
} from '../components/ui';
import { setAppLanguage } from '../i18n';
import { GOOGLE_FONTS_STYLESHEET_URL, loadExternalFonts } from '../lib/fonts';
import {
  formatDate,
  formatEgp,
  getApiBaseUrl,
  resolveApiUrl,
} from '../lib/formatters';

function ModalHarness({
  closeOnEscape = true,
  closeOnBackdropClick = true,
}: {
  closeOnEscape?: boolean;
  closeOnBackdropClick?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Button onClick={() => setOpen(true)}>Open Dialog</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Dialog Title"
        description="Dialog description text"
        closeButtonLabel="Close dialog"
        closeOnEscape={closeOnEscape}
        closeOnBackdropClick={closeOnBackdropClick}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary">Save</Button>
          </>
        }
      >
        <Input aria-label="Dialog Input" />
      </Modal>
    </div>
  );
}

function ConfirmLoadingHarness() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  return (
    <div>
      <Button onClick={() => setOpen(true)}>Open Confirm</Button>
      <Button onClick={() => setLoading(false)}>Finish Async</Button>
      <Button
        onClick={() => {
          setLoading(false);
          setOpen(false);
        }}
      >
        Complete And Close
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={() => setLoading(true)}
        title="Delete Saved Address"
        description="This action cannot be undone."
        confirmLabel="Confirm Delete"
        cancelLabel="Cancel Delete"
        closeButtonLabel="Close confirm"
        variant="danger"
        loading={loading}
      />
    </div>
  );
}

function ToastHarness() {
  const { notify, clearAll } = useToast();

  return (
    <div>
      <Button
        onClick={() =>
          notify({
            title: 'Saved successfully',
            description: 'Profile settings stored.',
            variant: 'success',
            durationMs: 3000,
          })
        }
      >
        Trigger Success Toast
      </Button>
      <Button
        onClick={() =>
          notify({
            title: 'Action failed',
            variant: 'danger',
            durationMs: 0,
          })
        }
      >
        Trigger Error Toast
      </Button>
      <Button
        onClick={() =>
          notify({
            id: 'replaceable-toast',
            title: 'First version',
            variant: 'info',
            durationMs: 2000,
          })
        }
      >
        Trigger Replaceable v1
      </Button>
      <Button
        onClick={() =>
          notify({
            id: 'replaceable-toast',
            title: 'Second version',
            variant: 'success',
            durationMs: 4000,
          })
        }
      >
        Trigger Replaceable v2
      </Button>
      <Button onClick={clearAll}>Clear All Toasts</Button>
    </div>
  );
}

function ThrowingComponent({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Synthetic render failure with secret_internal_trace');
  }
  return <p>Healthy content</p>;
}

describe('Design system primitives and accessibility', () => {
  it('renders Button loading and disabled states accurately', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    const { rerender } = render(
      <Button onClick={onClick} loading>
        Submitting
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Submitting' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();

    rerender(<Button onClick={onClick}>Submit</Button>);
    const activeButton = screen.getByRole('button', { name: 'Submit' });
    expect(activeButton).toBeEnabled();
    await user.click(activeButton);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('wires FormField label, hint, error alert, danger border styling, and custom IDs across Input and Select', () => {
    render(
      <div>
        <FormField
          label="Email Address"
          hint="We will send a verification link."
          error="Invalid email address."
          required
        >
          <Input id="custom-email-id" type="email" />
        </FormField>

        <FormField id="explicit-wrapper-id" label="Override Label" error="Selection required.">
          <Select
            id="ignored-child-id"
            options={[
              { value: 'a', label: 'Option A' },
              { value: 'b', label: 'Option B' },
            ]}
          />
        </FormField>

        <FormField label="Render Prop Field" hint="Helpful hint" error="Bad value">
          {(fieldProps) => <Input {...fieldProps} data-testid="render-prop-input" />}
        </FormField>
      </div>,
    );

    // Child explicit ID is preserved and matched by label[for].
    const emailInput = screen.getByLabelText(/Email Address/);
    expect(emailInput).toHaveAttribute('id', 'custom-email-id');
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput.className).toContain('border-danger-600');

    const describedBy = emailInput.getAttribute('aria-describedby') ?? '';
    const ids = describedBy.split(' ').filter(Boolean);
    expect(ids).toHaveLength(2);
    expect(ids).toContain('custom-email-id-hint');
    expect(ids).toContain('custom-email-id-error');

    // Explicit FormField id takes precedence over child id, and Select gets danger border.
    const selectControl = screen.getByLabelText(/Override Label/);
    expect(selectControl).toHaveAttribute('id', 'explicit-wrapper-id');
    expect(selectControl).toHaveAttribute('aria-invalid', 'true');
    expect(selectControl.className).toContain('border-danger-600');

    // Render-prop pattern wires id, aria-describedby, aria-invalid, and danger styling.
    const renderPropInput = screen.getByTestId('render-prop-input');
    expect(screen.getByLabelText(/Render Prop Field/)).toBe(renderPropInput);
    expect(renderPropInput).toHaveAttribute('aria-invalid', 'true');
    expect(renderPropInput.className).toContain('border-danger-600');
  });

  it('enforces aria-invalid precedence over prop spreading and supports adornments plus controlled/uncontrolled Input updates', async () => {
    const user = userEvent.setup();

    function ControlledInputDemo() {
      const [val, setVal] = useState('init');
      return (
        <div>
          <Input
            aria-label="Controlled"
            value={val}
            onChange={(event) => setVal(event.target.value)}
            startAdornment={<span data-testid="start-icon">@</span>}
            endAdornment={<span data-testid="end-icon">.com</span>}
          />
          <Input
            aria-label="Uncontrolled"
            defaultValue="hello"
            error
            aria-invalid={undefined}
          />
          <Select
            aria-label="Invalid Select"
            error
            aria-invalid={false}
            options={[{ value: 'x', label: 'X' }]}
          />
        </div>
      );
    }

    render(<ControlledInputDemo />);

    const controlled = screen.getByLabelText('Controlled');
    expect(screen.getByTestId('start-icon')).toBeInTheDocument();
    expect(screen.getByTestId('end-icon')).toBeInTheDocument();
    expect(controlled.className).toContain('ps-10');
    expect(controlled.className).toContain('pe-10');
    await user.clear(controlled);
    await user.type(controlled, 'updated');
    expect(controlled).toHaveValue('updated');

    const uncontrolled = screen.getByLabelText('Uncontrolled');
    expect(uncontrolled).toHaveAttribute('aria-invalid', 'true');
    expect(uncontrolled.className).toContain('border-danger-600');
    await user.type(uncontrolled, ' world');
    expect(uncontrolled).toHaveValue('hello world');

    const invalidSelect = screen.getByLabelText('Invalid Select');
    expect(invalidSelect).toHaveAttribute('aria-invalid', 'true');
    expect(invalidSelect.className).toContain('border-danger-600');
  });

  it('renders Card, Badge, Alert (with dismiss), Select, Skeleton, Spinner (non-duplicated label), Table, and EmptyState', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();

    render(
      <div>
        <Card>
          <CardHeader>
            <CardTitle>Controller Kit</CardTitle>
            <CardDescription>ESP32-S3 Dev Board</CardDescription>
          </CardHeader>
          <CardContent>
            <Badge variant="success" dot>
              In Stock
            </Badge>
            <Alert variant="warning" title="Notice" onDismiss={onDismiss} dismissLabel="Dismiss alert">
              Limited availability.
            </Alert>
            <Select
              aria-label="Board Variant"
              placeholder="Choose variant"
              options={[
                { value: 's3', label: 'ESP32-S3' },
                { value: 'c6', label: 'ESP32-C6' },
              ]}
            />
            <Skeleton data-testid="skeleton-block" variant="rect" />
            <Spinner label="Fetching specs" />
          </CardContent>
          <CardFooter>
            <Button>Inspect</Button>
          </CardFooter>
        </Card>

        <Table>
          <TableCaption>Hardware Inventory</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Part</TableHead>
              <TableHead>Qty</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>STM32F4</TableCell>
              <TableCell>12</TableCell>
            </TableRow>
          </TableBody>
        </Table>

        <EmptyState
          title="No addresses yet"
          description="Add a shipping address."
          action={<Button>Add Address</Button>}
        />
      </div>,
    );

    expect(screen.getByText('Controller Kit')).toBeInTheDocument();
    expect(screen.getByText('In Stock')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Limited availability.');

    const spinner = screen.getByRole('status');
    expect(spinner).toHaveTextContent('Fetching specs');
    expect(spinner).not.toHaveAttribute('aria-label');

    expect(screen.getByTestId('skeleton-block')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('No addresses yet')).toBeInTheDocument();

    const select = screen.getByLabelText('Board Variant');
    await user.selectOptions(select, 's3');
    expect(select).toHaveValue('s3');

    await user.click(screen.getByRole('button', { name: 'Dismiss alert' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('enforces Modal ARIA semantics, focus trapping, Escape/backdrop close, and focus/body overflow restoration', async () => {
    const user = userEvent.setup();
    document.body.style.overflow = 'auto';

    render(<ModalHarness />);

    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Dialog Title' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription('Dialog description text');
    expect(document.body.style.overflow).toBe('hidden');

    const closeBtn = screen.getByRole('button', { name: 'Close dialog' });
    const input = screen.getByLabelText('Dialog Input');
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    const saveBtn = screen.getByRole('button', { name: 'Save' });

    expect(document.activeElement).toBe(closeBtn);

    await user.tab();
    expect(document.activeElement).toBe(input);
    await user.tab();
    expect(document.activeElement).toBe(cancelBtn);
    await user.tab();
    expect(document.activeElement).toBe(saveBtn);
    await user.tab();
    expect(document.activeElement).toBe(closeBtn);

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(saveBtn);

    // Escape closes modal and restores focus + body overflow.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe('auto');

    // Reopen and verify backdrop click closes modal.
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByTestId('modal-backdrop'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
    expect(document.body.style.overflow).toBe('auto');

    document.body.style.overflow = '';
  });

  it('respects closeOnEscape={false}, closeOnBackdropClick={false}, and handles zero focusable children', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <ModalHarness closeOnEscape={false} closeOnBackdropClick={false} />,
    );

    await user.click(screen.getByRole('button', { name: 'Open Dialog' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByTestId('modal-backdrop'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Modal with zero focusable controls (disableClose disables header button, no footer/body controls)
    rerender(
      <Modal
        open
        onClose={onClose}
        title="Locked Notice"
        disableClose
        closeButtonLabel="Locked close"
      >
        <p>Please wait while processing...</p>
      </Modal>,
    );

    const lockedDialog = screen.getByRole('dialog', { name: 'Locked Notice' });
    expect(screen.getByRole('button', { name: 'Locked close' })).toBeDisabled();
    expect(document.activeElement).toBe(lockedDialog);

    await user.tab();
    expect(document.activeElement).toBe(lockedDialog);
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps ConfirmDialog focus, overflow, and close button stable across loading transitions without duplicating description', async () => {
    const user = userEvent.setup();
    document.body.style.overflow = 'scroll';

    render(<ConfirmLoadingHarness />);

    const openTrigger = screen.getByRole('button', { name: 'Open Confirm' });
    openTrigger.focus();
    await user.click(openTrigger);

    const dialog = screen.getByRole('dialog', { name: 'Delete Saved Address' });
    expect(dialog).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    // Description appears exactly once (no duplicate sr-only span).
    expect(screen.getAllByText('This action cannot be undone.')).toHaveLength(1);

    const confirmBtn = screen.getByRole('button', { name: 'Confirm Delete' });
    const cancelBtn = screen.getByRole('button', { name: 'Cancel Delete' });
    const closeBtn = screen.getByRole('button', { name: 'Close confirm' });

    // Transition loading: false -> true while dialog stays open.
    await user.click(confirmBtn);

    expect(confirmBtn).toBeDisabled();
    expect(cancelBtn).toBeDisabled();
    expect(closeBtn).toBeDisabled();
    expect(document.body.style.overflow).toBe('hidden');
    // Effect did NOT re-run and steal focus back to openTrigger or header close button.
    expect(document.activeElement).not.toBe(openTrigger);
    expect(document.activeElement).not.toBe(closeBtn);

    // Escape and backdrop click are ignored while loading.
    await user.keyboard('{Escape}');
    fireEvent.mouseDown(screen.getByTestId('modal-backdrop'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Complete async flow and close: focus restores to original trigger and overflow restores.
    fireEvent.click(screen.getByRole('button', { name: 'Complete And Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(openTrigger);
    expect(document.body.style.overflow).toBe('scroll');

    document.body.style.overflow = '';
  });

  it('supports WAI-ARIA Tabs: controlled mode, disabled tab skipping, local dir subtrees, and invalid active value reachability', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();

    function ControlledTabsDemo() {
      const [active, setActive] = useState('one');
      return (
        <div>
          {/* Local LTR subtree inside an RTL document */}
          <div dir="ltr">
            <Tabs
              value={active}
              onValueChange={(next) => {
                setActive(next);
                onValueChange(next);
              }}
            >
              <TabList label="Controlled LTR Sections">
                <Tab value="one">Tab One</Tab>
                <Tab value="two" disabled>
                  Tab Two (Disabled)
                </Tab>
                <Tab value="three">Tab Three</Tab>
              </TabList>
              <TabPanel value="one">Panel One Content</TabPanel>
              <TabPanel value="two">Panel Two Content</TabPanel>
              <TabPanel value="three">Panel Three Content</TabPanel>
            </Tabs>
          </div>

          {/* Missing/invalid active value must still leave first enabled tab keyboard-reachable */}
          <Tabs defaultValue="nonexistent">
            <TabList label="Fallback Sections">
              <Tab value="disabled-first" disabled>
                Disabled First
              </Tab>
              <Tab value="reachable-second">Reachable Second</Tab>
              <Tab value="third">Third</Tab>
            </TabList>
            <TabPanel value="reachable-second">Reachable Panel</TabPanel>
          </Tabs>
        </div>
      );
    }

    expect(document.documentElement.dir).toBe('rtl');
    render(<ControlledTabsDemo />);

    const tabOne = screen.getByRole('tab', { name: 'Tab One' });
    const tabThree = screen.getByRole('tab', { name: 'Tab Three' });

    // Inside local dir="ltr" container, ArrowRight advances and skips disabled Tab Two.
    tabOne.focus();
    await user.keyboard('{ArrowRight}');
    expect(onValueChange).toHaveBeenCalledWith('three');
    expect(tabThree).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Panel Three Content')).toBeInTheDocument();

    // Missing/invalid defaultValue keeps first enabled tab reachable (tabIndex=0).
    const disabledFirst = screen.getByRole('tab', { name: 'Disabled First' });
    const reachableSecond = screen.getByRole('tab', { name: 'Reachable Second' });
    const third = screen.getByRole('tab', { name: 'Third' });

    await waitFor(() => {
      expect(reachableSecond).toHaveAttribute('tabindex', '0');
    });
    expect(disabledFirst).toHaveAttribute('tabindex', '-1');
    expect(third).toHaveAttribute('tabindex', '-1');

    // Document-level RTL Tabs behavior: ArrowLeft advances.
    await setAppLanguage('ar', { persist: false });
    reachableSecond.focus();
    await user.keyboard('{ArrowLeft}');
    expect(third).toHaveAttribute('aria-selected', 'true');
  });

  it('announces Toast notifications without nested ARIA live regions, handles eviction, replacement, clearAll, and StrictMode', () => {
    vi.useFakeTimers();

    try {
      render(
        <StrictMode>
          <ToastProvider
            maxToasts={2}
            closeLabel="Dismiss toast"
            regionLabel="App Notifications"
          >
            <ToastHarness />
          </ToastProvider>
        </StrictMode>,
      );

      const region = screen.getByRole('region', { name: 'App Notifications' });
      expect(region).not.toHaveAttribute('aria-live');

      // Emit success + danger toasts and verify zero nested aria-live ancestors.
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Success Toast' }));
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Error Toast' }));

      const statusToast = screen.getByRole('status');
      const alertToast = screen.getByRole('alert');
      expect(statusToast).toHaveAttribute('aria-live', 'polite');
      expect(alertToast).toHaveAttribute('aria-live', 'assertive');
      expect(statusToast.parentElement?.closest('[aria-live]')).toBeNull();
      expect(alertToast.parentElement?.closest('[aria-live]')).toBeNull();

      // Emit a 3rd toast exceeding maxToasts={2}: oldest ('Saved successfully') is evicted.
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Replaceable v1' }));
      expect(screen.queryByText('Saved successfully')).not.toBeInTheDocument();
      expect(screen.getByText('Action failed')).toBeInTheDocument();
      expect(screen.getByText('First version')).toBeInTheDocument();

      // Replace the same toast id before its 2000ms timer expires: timer resets to 4000ms.
      act(() => {
        vi.advanceTimersByTime(1500);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Trigger Replaceable v2' }));
      expect(screen.queryByText('First version')).not.toBeInTheDocument();
      expect(screen.getByText('Second version')).toBeInTheDocument();

      // After another 1000ms (2500ms total since v1), v2 must still be visible (proving v1 timer was cleared).
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByText('Second version')).toBeInTheDocument();

      // After full 4000ms since v2, v2 auto-dismisses while persistent error toast remains.
      act(() => {
        vi.advanceTimersByTime(3100);
      });
      expect(screen.queryByText('Second version')).not.toBeInTheDocument();
      expect(screen.getByText('Action failed')).toBeInTheDocument();

      // clearAll() clears remaining toasts immediately.
      fireEvent.click(screen.getByRole('button', { name: 'Clear All Toasts' }));
      expect(screen.queryByText('Action failed')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('catches render errors in ErrorBoundary without leaking internal error details and recovers on retry', async () => {
    const user = userEvent.setup();
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onError = vi.fn();

    let shouldThrow = true;
    const { rerender } = render(
      <ErrorBoundary onError={onError}>
        <ThrowingComponent shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toBeInTheDocument();
    expect(alert.textContent).not.toContain('secret_internal_trace');
    expect(onError).toHaveBeenCalledTimes(1);

    shouldThrow = false;
    rerender(
      <ErrorBoundary onError={onError}>
        <ThrowingComponent shouldThrow={shouldThrow} />
      </ErrorBoundary>,
    );

    await user.click(screen.getByRole('button'));
    expect(screen.getByText('Healthy content')).toBeInTheDocument();

    consoleErrorSpy.mockRestore();
  });

  it('validates API base URLs and paths strictly while preserving proxy and HTTP(S) behavior', () => {
    const egpEn = formatEgp(25050, 'en');
    const egpAr = formatEgp(25050, 'ar');
    expect(egpEn).toContain('250.50');
    expect(egpAr.length).toBeGreaterThan(0);
    expect(formatEgp(Number.NaN, 'en')).toBe('');

    const formattedDate = formatDate('2026-06-15T12:00:00.000Z', 'en');
    expect(formattedDate).toContain('2026');
    expect(formatDate('not-a-date', 'en')).toBe('');

    // Proxy mode when VITE_API_BASE_URL is unset or whitespace-only
    expect(getApiBaseUrl(undefined)).toBe('');
    expect(getApiBaseUrl('   ')).toBe('');
    expect(resolveApiUrl('/api/v1/health', undefined)).toBe('/api/v1/health');
    expect(resolveApiUrl('api/v1/health', '  ')).toBe('/api/v1/health');

    // Valid HTTP and HTTPS base URLs
    expect(getApiBaseUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(getApiBaseUrl('http://127.0.0.1:4000/prefix///')).toBe(
      'http://127.0.0.1:4000/prefix',
    );
    expect(resolveApiUrl('/api/v1/health', 'https://api.example.com///')).toBe(
      'https://api.example.com/api/v1/health',
    );

    // Rejects unsupported schemes, protocol-relative URLs, credentials, query/hash, and malformed URLs
    expect(() => getApiBaseUrl('javascript:alert(1)')).toThrow(/unsupported protocol/i);
    expect(() => getApiBaseUrl('ftp://files.example.com')).toThrow(/unsupported protocol/i);
    expect(() => getApiBaseUrl('data:text/plain,hello')).toThrow(/unsupported protocol/i);
    expect(() => getApiBaseUrl('//evil.example')).toThrow(/protocol-relative/i);
    expect(() => getApiBaseUrl('not a valid url')).toThrow(/valid absolute/i);
    expect(() => getApiBaseUrl('https://user:pass@api.example.com')).toThrow(
      /credentials/i,
    );
    expect(() => getApiBaseUrl('https://api.example.com?foo=bar')).toThrow(
      /query strings and fragments/i,
    );

    // Rejects protocol-relative paths, full external URLs, schemes, backslashes, and empty paths
    expect(() => resolveApiUrl('//evil.example/api', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('https://evil.example/api', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('javascript:alert(1)', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('/\\evil.example/api', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('   ', '')).toThrow(/non-empty relative path/i);
  });

  it('loads external Google Fonts stylesheet non-blockingly and cleans up cleanly on load error', () => {
    const link = loadExternalFonts(document);
    expect(link).not.toBeNull();
    expect(link?.rel).toBe('stylesheet');
    expect(link?.href).toBe(GOOGLE_FONTS_STYLESHEET_URL);
    expect(link?.getAttribute('onload')).toBeNull();

    // Idempotent: second call returns the same link node without duplicating.
    expect(loadExternalFonts(document)).toBe(link);

    // Simulated network failure removes the failed link cleanly.
    link?.dispatchEvent(new Event('error'));
    expect(link?.isConnected).toBe(false);
  });

  it('renders <App /> cleanly in Arabic RTL and switches to English LTR with zero console errors', async () => {
    const user = userEvent.setup();
    const consoleErrorSpy = vi.spyOn(console, 'error');
    const consoleWarnSpy = vi.spyOn(console, 'warn');

    render(<App />);

    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'بنية هندسية حديثة للتعلم العملي ومتجر الإلكترونيات',
    );

    await user.click(screen.getByRole('button', { name: 'Switch to English' }));

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dir).toBe('ltr');
    });

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Modern Engineering Foundation for Hands-On Learning & Hardware Commerce',
    );

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(consoleWarnSpy).not.toHaveBeenCalled();

    consoleErrorSpy.mockRestore();
    consoleWarnSpy.mockRestore();
  });
});
