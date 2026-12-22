//! Built-in symbol library offered by the Asset picker.
//!
//! Clean monochrome SVG symbols (64×64 viewBox) covering the common pedal
//! markings: polarity (+ / −), signal in/out text and arrows, jack symbols,
//! power / 9V / ground / battery, diode and waveform.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct SymbolInfo {
    pub id: String,
    pub name: String,
    pub category: String,
    pub svg: String,
}

pub struct SymbolDef {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub body: &'static str,
}

const INK: &str = "#0a0806";

pub const SYMBOLS: &[SymbolDef] = &[
    SymbolDef {
        id: "plus",
        name: "Plus (+)",
        category: "Polarity",
        body: r##"<path d="M32 12v40M12 32h40"/>"##,
    },
    SymbolDef {
        id: "minus",
        name: "Minus (−)",
        category: "Polarity",
        body: r##"<path d="M12 32h40"/>"##,
    },
    SymbolDef {
        id: "in-text",
        name: "IN",
        category: "Labels",
        body: r##"<path d="M12 18v28M24 46V18l16 28V18"/>"##,
    },
    SymbolDef {
        id: "out-text",
        name: "OUT",
        category: "Labels",
        body: r##"<circle cx="13" cy="32" r="9.5"/><path d="M28 20v16a6 6 0 0 0 12 0V20M46 20h14M53 20v26"/>"##,
    },
    SymbolDef {
        id: "arrow-right",
        name: "Arrow right",
        category: "Arrows",
        body: r##"<path d="M10 32h38M36 18l14 14-14 14"/>"##,
    },
    SymbolDef {
        id: "arrow-left",
        name: "Arrow left",
        category: "Arrows",
        body: r##"<path d="M54 32H16M28 18L14 32l14 14"/>"##,
    },
    SymbolDef {
        id: "arrow-up",
        name: "Arrow up",
        category: "Arrows",
        body: r##"<path d="M32 54V16M18 28l14-14 14 14"/>"##,
    },
    SymbolDef {
        id: "arrow-down",
        name: "Arrow down",
        category: "Arrows",
        body: r##"<path d="M32 10v38M18 36l14 14 14-14"/>"##,
    },
    SymbolDef {
        id: "jack-in",
        name: "Input jack",
        category: "Jacks",
        body: r##"<circle cx="38" cy="32" r="14"/><path d="M6 32h20M18 24l8 8-8 8"/>"##,
    },
    SymbolDef {
        id: "jack-out",
        name: "Output jack",
        category: "Jacks",
        body: r##"<circle cx="26" cy="32" r="14"/><path d="M38 32h20M50 24l8 8-8 8"/>"##,
    },
    SymbolDef {
        id: "power",
        name: "Power",
        category: "Power",
        body: r##"<path d="M32 10v20"/><path d="M20 17a19 19 0 1 0 24 0"/>"##,
    },
    SymbolDef {
        id: "nine-volt",
        name: "9V",
        category: "Power",
        body: r##"<circle cx="20" cy="22" r="8"/><path d="M28 22v10a9 9 0 0 1-9 9"/><path d="M38 16l8 28 8-28"/>"##,
    },
    SymbolDef {
        id: "ground",
        name: "Ground",
        category: "Power",
        body: r##"<path d="M32 10v14M14 30h36M20 38h24M26 46h12"/>"##,
    },
    SymbolDef {
        id: "battery",
        name: "Battery",
        category: "Power",
        body: r##"<rect x="8" y="21" width="40" height="22" rx="4"/><path d="M52 28h6v8h-6"/><path d="M16 27v10M11 32h10M35 32h8"/>"##,
    },
    SymbolDef {
        id: "diode",
        name: "Diode",
        category: "Circuit",
        body: r##"<path d="M16 18l24 14-24 14z" fill="#0a0806"/><path d="M40 18v28"/><path d="M36 12l8-6M44 16l8-6"/>"##,
    },
    SymbolDef {
        id: "wave",
        name: "Waveform",
        category: "Circuit",
        body: r##"<path d="M6 32c4-18 10-18 14 0s10 18 14 0 10-18 14 0 8 10 10 2"/>"##,
    },
];

pub fn symbol_def(id: &str) -> Option<&'static SymbolDef> {
    SYMBOLS.iter().find(|s| s.id == id)
}

/// Complete SVG document for a built-in symbol.
pub fn symbol_svg(def: &SymbolDef) -> String {
    format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none" stroke="{INK}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">{}</svg>"##,
        def.body
    )
}

/// Library entries for the interface (with full SVG markup for thumbnails).
pub fn library() -> Vec<SymbolInfo> {
    SYMBOLS
        .iter()
        .map(|d| SymbolInfo {
            id: d.id.to_string(),
            name: d.name.to_string(),
            category: d.category.to_string(),
            svg: symbol_svg(d),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_is_unique_and_embeds_svg() {
        let mut ids = std::collections::HashSet::new();
        for d in SYMBOLS {
            assert!(ids.insert(d.id), "duplicate symbol id {}", d.id);
            let svg = symbol_svg(d);
            let loaded = crate::asset::svg_to_loaded_asset(d.id, &svg)
                .unwrap_or_else(|e| panic!("symbol {} failed: {e}", d.id));
            assert_eq!((loaded.width, loaded.height), (64, 64));
            assert!(loaded.data_url.starts_with("data:image/svg+xml;base64,"));
            let text = crate::asset::decode_data_url_text(&loaded.data_url).unwrap();
            assert!(text.contains("<path") && text.contains("<svg"));
        }
        assert!(symbol_def("plus").is_some());
        assert!(symbol_def("nope").is_none());
        assert_eq!(library().len(), SYMBOLS.len());
        assert!(library()[0].svg.contains("<path"));
    }
}
