//! The address bar of the browser in front through UI Automation (RF-21), ported from `timelog-sync`'s
//! `address_bar.py`. Only the browser's toolbars are searched (Chromium's ToolbarView, Firefox's nav-bar),
//! never the page.

use uiautomation::core::UICondition;
use uiautomation::patterns::UIValuePattern;
use uiautomation::types::{ControlType, Handle, TreeScope, UIProperty};
use uiautomation::variants::Variant;
use uiautomation::{UIAutomation, UIElement};

use crate::modules::timelog::rules;
use crate::ports::PortError;
use crate::ports::activity::{AddressBar, AddressBarReader, ForegroundWindow};

// Caps from timelog-sync: enough for every browser seen, and a slow UI tree can't stall the tracker.
const MAX_TOOLBARS: usize = 6;
const MAX_BUTTONS: usize = 40;
const MAX_EDITS: usize = 4;

/// Must be created on the thread that reads: COM objects belong to it.
pub struct UiaAddressBar {
    automation: UIAutomation,
    toolbars: UICondition,
    buttons: UICondition,
    edits: UICondition,
}

fn failed(error: uiautomation::Error) -> PortError {
    PortError::Failed(error.to_string())
}

impl UiaAddressBar {
    pub fn new() -> Result<Self, PortError> {
        let automation = UIAutomation::new().map_err(failed)?;
        let of_type = |kind: ControlType| {
            automation
                .create_property_condition(
                    UIProperty::ControlType,
                    Variant::from(kind as i32),
                    None,
                )
                .map_err(failed)
        };
        Ok(Self {
            toolbars: of_type(ControlType::ToolBar)?,
            buttons: of_type(ControlType::Button)?,
            edits: of_type(ControlType::Edit)?,
            automation,
        })
    }

    fn all(&self, element: &UIElement, condition: &UICondition, limit: usize) -> Vec<UIElement> {
        let mut found = element
            .find_all(TreeScope::Descendants, condition)
            .unwrap_or_default();
        found.truncate(limit);
        found
    }
}

impl AddressBarReader for UiaAddressBar {
    fn read(&self, window: &ForegroundWindow) -> Result<Option<AddressBar>, PortError> {
        let root = self
            .automation
            .element_from_handle(Handle::from(window.handle))
            .map_err(failed)?;
        // Chrome's accessible window name can say «Incognito» although its window title doesn't.
        let private = AddressBar {
            text: String::new(),
            editing: false,
            private: true,
        };
        if rules::is_private(&root.get_name().map_err(failed)?) {
            return Ok(Some(private));
        }
        let mut found = None;
        for toolbar in self.all(&root, &self.toolbars, MAX_TOOLBARS) {
            // Chromium's profile button reads «Incognito» / «InPrivate» even when the title doesn't.
            let buttons = self.all(&toolbar, &self.buttons, MAX_BUTTONS);
            if buttons
                .iter()
                .any(|button| rules::is_private(&button.get_name().unwrap_or_default()))
            {
                return Ok(Some(private));
            }
            if found.is_some() {
                continue;
            }
            for edit in self.all(&toolbar, &self.edits, MAX_EDITS) {
                let Ok(text) = edit
                    .get_pattern::<UIValuePattern>()
                    .and_then(|pattern| pattern.get_value())
                else {
                    continue;
                };
                if rules::normalize_address(&text).is_some() {
                    let editing = edit.has_keyboard_focus().unwrap_or(false);
                    found = Some(AddressBar {
                        text,
                        editing,
                        private: false,
                    });
                    break;
                }
            }
        }
        Ok(found)
    }
}
