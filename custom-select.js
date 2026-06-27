/**
 * Custom Dropdown Select Component
 * High-fidelity, smooth animations, and glassmorphism styling.
 * Synchronizes seamlessly with original <select> elements, supporting i18n updates and state changes.
 */

export function initCustomSelect(selectElement) {
  if (!selectElement || selectElement.dataset.customSelectInitialized) return;
  selectElement.dataset.customSelectInitialized = "true";

  // Hide the original select elements accessibility-friendly
  selectElement.classList.add("visually-hidden-select");

  // Create wrapper
  const wrapper = document.createElement("div");
  wrapper.className = "custom-select-wrapper";
  
  if (selectElement.style.maxWidth) {
    wrapper.style.maxWidth = selectElement.style.maxWidth;
  }
  if (selectElement.id) {
    wrapper.dataset.for = selectElement.id;
  }

  // Create trigger button
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "custom-select-trigger";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");

  const valueSpan = document.createElement("span");
  valueSpan.className = "custom-select-value";
  trigger.appendChild(valueSpan);

  const arrowSpan = document.createElement("span");
  arrowSpan.className = "custom-select-arrow";
  arrowSpan.innerHTML = `
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="6 9 12 15 18 9"></polyline>
    </svg>
  `;
  trigger.appendChild(arrowSpan);
  wrapper.appendChild(trigger);

  // Create menu panel
  const menu = document.createElement("div");
  menu.className = "custom-select-menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  wrapper.appendChild(menu);

  // Insert wrapper right after the original select element
  selectElement.parentNode.insertBefore(wrapper, selectElement.nextSibling);

  // Render options from original select
  function renderOptions() {
    menu.innerHTML = "";
    const options = selectElement.options;
    const selectedValue = selectElement.value;
    let selectedText = "";

    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      const item = document.createElement("div");
      item.className = "custom-select-item";
      item.dataset.value = option.value;
      item.textContent = option.textContent;
      item.setAttribute("role", "option");

      if (option.value === selectedValue) {
        item.classList.add("selected");
        item.setAttribute("aria-selected", "true");
        selectedText = option.textContent;
      }

      item.addEventListener("click", (e) => {
        e.stopPropagation();
        if (selectElement.disabled) return;
        
        if (selectElement.value !== option.value) {
          selectElement.value = option.value;
          // Dispatch change & input events to trigger existing business logic
          selectElement.dispatchEvent(new Event("change", { bubbles: true }));
          selectElement.dispatchEvent(new Event("input", { bubbles: true }));
        }
        
        closeMenu();
      });

      menu.appendChild(item);
    }

    valueSpan.textContent = selectedText || selectElement.value || "";
  }

  // Toggle dropdown states
  function openMenu() {
    if (selectElement.disabled) return;
    
    // Close other custom dropdowns on the page
    document.querySelectorAll(".custom-select-menu").forEach((otherMenu) => {
      if (otherMenu !== menu) {
        otherMenu.hidden = true;
        const otherTrigger = otherMenu.previousElementSibling;
        if (otherTrigger) otherTrigger.setAttribute("aria-expanded", "false");
        const otherWrapper = otherMenu.parentNode;
        if (otherWrapper) otherWrapper.classList.remove("is-open");
      }
    });

    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    wrapper.classList.add("is-open");
  }

  function closeMenu() {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    wrapper.classList.remove("is-open");
  }

  // Event Listeners
  trigger.addEventListener("click", (e) => {
    e.stopPropagation();
    if (menu.hidden) {
      openMenu();
    } else {
      closeMenu();
    }
  });

  // Sync state when native select is changed programmatically
  selectElement.addEventListener("change", renderOptions);

  // Sync disabled state
  const syncDisabledState = () => {
    if (selectElement.disabled) {
      wrapper.classList.add("is-disabled");
      trigger.disabled = true;
      closeMenu();
    } else {
      wrapper.classList.remove("is-disabled");
      trigger.disabled = false;
    }
  };

  syncDisabledState();

  // Watch for dynamic updates to options or attributes
  const observer = new MutationObserver((mutations) => {
    renderOptions();
    syncDisabledState();
  });

  observer.observe(selectElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["disabled"]
  });

  // Initial render
  renderOptions();

  // Global click outside to close
  document.addEventListener("click", (e) => {
    if (!wrapper.contains(e.target)) {
      closeMenu();
    }
  });
}

export function initAllCustomSelects() {
  document.querySelectorAll("select").forEach((select) => {
    initCustomSelect(select);
  });
}
