/**
 * Cockpit Impact Check-in Module
 */

export function getImpactCheckinCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // IMPACT CHECK-IN HANDLERS
  // ══════════════════════════════════════════════════════════════

  window.dismissCheckIn = async function(checkInId) {
    try {
      const response = await fetch('/api/feedback/dismiss-checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkInId })
      });
      
      if (response.ok) {
        const card = document.querySelector(\`[data-checkin-id="\${checkInId}"]\`);
        if (card) {
          card.style.opacity = '0';
          setTimeout(() => card.remove(), 300);
        }
        showToast('✓ Check-in dismissed');
      } else {
        throw new Error('Failed to dismiss check-in');
      }
    } catch (error) {
      console.error('Error dismissing check-in:', error);
      showToast('⚠️ Failed to dismiss check-in');
    }
  };

  window.applyToSimilar = async function(checkInId, recommendation) {
    try {
      const response = await fetch('/api/feedback/apply-to-similar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkInId, recommendation })
      });
      
      if (response.ok) {
        showToast('✓ Applied to similar tasks');
        setTimeout(() => window.location.reload(), 1000);
      } else {
        throw new Error('Failed to apply to similar tasks');
      }
    } catch (error) {
      console.error('Error applying to similar tasks:', error);
      showToast('⚠️ Failed to apply to similar tasks');
    }
  };
`;
}
