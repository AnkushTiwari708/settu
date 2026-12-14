// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App.tsx';

describe('Settu Full-Stack UI E2E User Journeys', () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    document.documentElement.classList.remove('dark');
    localStorage.clear();
    const baseUrl = process.env.SETTU_TEST_API_URL;
    if (!baseUrl) {
      throw new Error('SETTU_TEST_API_URL not initialized');
    }

    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/')) {
        return realFetch(`${baseUrl}${url}`, init);
      }
      return realFetch(input, init);
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('executes full multi-role journey: Theme, Farmer Voice Listing, Admin Approval, Buyer Purchase, Ops Delivery, Acceptance & Dispute Resolution', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getAllByRole('heading', { name: 'Desi Tomato' })[0]).toBeInTheDocument();
    });

    // 1. Toggle dark mode & verify persistence
    fireEvent.click(screen.getByRole('button', { name: /switch to dark theme/i }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('settu_theme')).toBe('dark');

    // 2. Farmer creates and publishes a listing using Voice Demo + DEMO AI Check
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    fireEvent.click(await screen.findByRole('button', { name: /Ramesh Patidar/i }));

    await waitFor(() => {
      expect(screen.getByText(/सेतु किसान पोर्टल/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    await waitFor(() => {
      expect(screen.getByText('Settu Farmer Portal')).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'New Listing' })[0]);
    fireEvent.click(screen.getByRole('button', { name: /500 किलो देसी टमाटर/i }));
    fireEvent.click(screen.getByRole('button', { name: /Run Quality Check \(DEMO\)/i }));
    await waitFor(() => {
      expect(screen.getByText(/Suggested Grade:/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit Listing for Review/i }));
    await waitFor(() => {
      expect(screen.getByText(/submitted for Admin review/i)).toBeInTheDocument();
    });

    // 3. Admin approves listing
    fireEvent.click(screen.getByRole('button', { name: /Ramesh/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Ananya Sharma/i }));
    await waitFor(() => {
      expect(screen.getByText('Operations Analytics')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /KYC & Moderation/i }));
    const approveBtns = await screen.findAllByRole('button', { name: /Approve/i });
    fireEvent.click(approveBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/listing approved/i)).toBeInTheDocument();
    });

    // 4. Buyer places order & completes sandbox payment
    fireEvent.click(screen.getByRole('button', { name: /Ananya/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Vikram Agarwal/i }));
    await waitFor(() => {
      expect(screen.getByText(/Verified harvest lots directly from Indore farm gates/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Inspect & Buy/i })[0]);
    await waitFor(() => {
      expect(screen.getByText('Itemised Price Breakdown')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Proceed to Sandbox Payment/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Simulate Payment Success/i }));
    await waitFor(() => {
      expect(screen.getByText(/Sandbox payment authorized/i)).toBeInTheDocument();
    });

    // 5. Farmer confirms incoming order
    fireEvent.click(screen.getByRole('button', { name: /Vikram/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Ramesh Patidar/i }));
    const orderTabBtns = await screen.findAllByRole('button', { name: /ऑर्डर/i });
    fireEvent.click(orderTabBtns[0]);
    const confirmBtns = await screen.findAllByRole('button', { name: /ऑर्डर स्वीकार करें/i });
    fireEvent.click(confirmBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/ऑर्डर स्वीकार किया गया/i)).toBeInTheDocument();
    });

    // 6. Field Agent verifies weight & grade
    fireEvent.click(screen.getByRole('button', { name: /Ramesh/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Mahesh Verma/i }));
    const verifyBtns = await screen.findAllByRole('button', { name: /Submit Weighment & Grade Check/i });
    fireEvent.click(verifyBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/verified and ready for pickup assignment/i)).toBeInTheDocument();
    });

    // 7. Admin assigns Driver & Vehicle
    fireEvent.click(screen.getByRole('button', { name: /Mahesh/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Ananya Sharma/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Pickup & Delivery/i }));
    const assignBtns = await screen.findAllByRole('button', { name: /Assign Pickup/i });
    fireEvent.click(assignBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/Updated logistics \(assign_pickup\)/i)).toBeInTheDocument();
    });

    // 8. Driver records pickup & delivery proof -> Inspection Window
    fireEvent.click(screen.getByRole('button', { name: /Ananya/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Suresh Yadav/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Suresh/i })).toBeInTheDocument();
    });
    fireEvent.click(await screen.findByRole('button', { name: /Record Pickup Proof/i }));
    await waitFor(() => {
      expect(screen.getByText(/Updated logistics \(confirm_pickup\)/i)).toBeInTheDocument();
    });
    fireEvent.click(await screen.findByRole('button', { name: /Confirm Delivery/i }));
    await waitFor(() => {
      expect(screen.getByText(/Updated logistics \(confirm_delivery\)/i)).toBeInTheDocument();
    });

    // 9. Buyer accepts delivery -> Farmer payout status released (DEMO)
    fireEvent.click(screen.getByRole('button', { name: /Suresh/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Vikram Agarwal/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fireEvent.click(await screen.findByRole('button', { name: /My Orders & Tracking/i }));
    const acceptDelivBtns = await screen.findAllByRole('button', { name: /Accept Delivery/i });
    fireEvent.click(acceptDelivBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/Farmer payout status updated to RELEASED_DEMO/i)).toBeInTheDocument();
    });
  });

  it('completes Buyer dispute submission pausing payout and Admin dispute resolution in UI', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByRole('heading', { name: 'Desi Tomato' })[0]).toBeInTheDocument();
    });

    // Buyer filters to Indore Red Onion and places order
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    fireEvent.click(await screen.findByRole('button', { name: /Vikram Agarwal/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Vikram/i })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Filter by crop/i), { target: { value: 'crop-onion' } });
    fireEvent.click(screen.getAllByRole('button', { name: /Inspect & Buy/i })[0]);
    fireEvent.click(await screen.findByRole('button', { name: /Proceed to Sandbox Payment/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Simulate Payment Success/i }, { timeout: 4000 }));
    await waitFor(() => {
      expect(screen.getByText(/Sandbox payment authorized/i)).toBeInTheDocument();
    });

    // Farmer Sunita confirms order
    fireEvent.click(screen.getByRole('button', { name: /Vikram/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Sunita Choudhary/i }));
    const orderTabBtns = await screen.findAllByRole('button', { name: /ऑर्डर/i });
    fireEvent.click(orderTabBtns[0]);
    const confirmBtns = await screen.findAllByRole('button', { name: /ऑर्डर स्वीकार करें/i });
    fireEvent.click(confirmBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/ऑर्डर स्वीकार किया गया/i)).toBeInTheDocument();
    });

    // Field Agent verifies
    fireEvent.click(screen.getByRole('button', { name: /Sunita/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Mahesh Verma/i }));
    const verifyBtns = await screen.findAllByRole('button', { name: /Submit Weighment & Grade Check/i });
    fireEvent.click(verifyBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/verified and ready for pickup assignment/i)).toBeInTheDocument();
    });

    // Admin assigns pickup -> Driver delivers -> Inspection Window
    fireEvent.click(screen.getByRole('button', { name: /Mahesh/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Ananya Sharma/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Pickup & Delivery/i }));
    const assignBtns = await screen.findAllByRole('button', { name: /Assign Pickup/i });
    fireEvent.click(assignBtns[0]);
    await waitFor(() => {
      expect(screen.getByText(/Updated logistics \(assign_pickup\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Ananya/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Suresh Yadav/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Suresh/i })).toBeInTheDocument();
    });
    fireEvent.click(await screen.findByRole('button', { name: /Record Pickup Proof/i }));
    await waitFor(() => {
      expect(screen.getByText(/Updated logistics \(confirm_pickup\)/i)).toBeInTheDocument();
    });
    fireEvent.click(await screen.findByRole('button', { name: /Confirm Delivery/i }));
    await waitFor(() => {
      expect(screen.getByText(/Updated logistics \(confirm_delivery\)/i)).toBeInTheDocument();
    });

    // Buyer raises dispute during inspection window
    fireEvent.click(screen.getByRole('button', { name: /Suresh/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Vikram Agarwal/i }));
    fireEvent.click(await screen.findByRole('button', { name: /My Orders & Tracking/i }));
    const disputeBtns = await screen.findAllByRole('button', { name: /Raise Dispute/i });
    fireEvent.click(disputeBtns[0]);

    fireEvent.change(screen.getByLabelText(/Dispute Reason/i), {
      target: { value: 'Spoilage or bruising above grade tolerance' },
    });
    fireEvent.change(screen.getByLabelText(/Evidence Details/i), {
      target: { value: '2 sacks showed neck rot on arrival' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit Dispute & Pause Payout/i }));
    await waitFor(() => {
      expect(screen.getByText(/Farmer payout is paused/i)).toBeInTheDocument();
    });

    // Admin reviews and resolves dispute
    fireEvent.click(screen.getByRole('button', { name: /Vikram/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Ananya Sharma/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Disputes & Payouts/i }));
    const refundBtn = await screen.findByRole('button', { name: /Refund Buyer \(DEMO\)/i });
    fireEvent.click(refundBtn);
    await waitFor(() => {
      expect(screen.getByText(/Dispute resolved: Refunded to buyer \(DEMO\)/i)).toBeInTheDocument();
    });
  });

  it('prevents unauthorized users from accessing Operations Console', async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByRole('heading', { name: 'Desi Tomato' })[0]).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Admin & Ops' }));
    expect(screen.getByText('Operations & Admin Console')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign In to Operations Console/i })).toBeInTheDocument();
  });
});
