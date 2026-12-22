//! Layer panel organization: the layer tree, effective visibility/locking and
//! render ordering helpers.
//!
//! [`Project::layers`] is a front-to-back tree (index 0 is the topmost row in
//! the Layers panel). Every part, label and light appears exactly once as a
//! leaf; [`normalize`] repairs projects saved before the layer tree existed or
//! with an inconsistent tree. Group ids live in their own sequence (separate
//! from item ids) and are allocated as `max_group_id + 1`.

use std::collections::HashSet;

use crate::model::{
    GroupKind, Label, LayerGroup, LayerNode, LayerRef, Light, Part, Project, MAX_COLOR_TAG,
};

/// The effective visibility and lock state of every item, taking all ancestor
/// groups into account.
#[derive(Default, Debug)]
pub struct LayerFlags {
    pub hidden_parts: HashSet<u64>,
    pub hidden_labels: HashSet<u64>,
    pub hidden_lights: HashSet<u64>,
    pub locked_parts: HashSet<u64>,
    pub locked_labels: HashSet<u64>,
    pub locked_lights: HashSet<u64>,
}

impl LayerFlags {
    pub fn part_hidden(&self, id: u64) -> bool {
        self.hidden_parts.contains(&id)
    }
    pub fn label_hidden(&self, id: u64) -> bool {
        self.hidden_labels.contains(&id)
    }
    pub fn light_hidden(&self, id: u64) -> bool {
        self.hidden_lights.contains(&id)
    }
    pub fn part_locked(&self, id: u64) -> bool {
        self.locked_parts.contains(&id)
    }
    pub fn label_locked(&self, id: u64) -> bool {
        self.locked_labels.contains(&id)
    }
    pub fn light_locked(&self, id: u64) -> bool {
        self.locked_lights.contains(&id)
    }
}

pub fn effective_flags(project: &Project) -> LayerFlags {
    fn walk(nodes: &[LayerNode], hidden: bool, locked: bool, flags: &mut LayerFlags) {
        for node in nodes {
            match node {
                LayerNode::Group { group } => {
                    walk(
                        &group.children,
                        hidden || !group.visible,
                        locked || group.locked,
                        flags,
                    );
                }
                LayerNode::Part { id } => {
                    if hidden {
                        flags.hidden_parts.insert(*id);
                    }
                    if locked {
                        flags.locked_parts.insert(*id);
                    }
                }
                LayerNode::Label { id } => {
                    if hidden {
                        flags.hidden_labels.insert(*id);
                    }
                    if locked {
                        flags.locked_labels.insert(*id);
                    }
                }
                LayerNode::Light { id } => {
                    if hidden {
                        flags.hidden_lights.insert(*id);
                    }
                    if locked {
                        flags.locked_lights.insert(*id);
                    }
                }
            }
        }
    }

    let mut flags = LayerFlags::default();
    for part in &project.parts {
        if !part.visible {
            flags.hidden_parts.insert(part.id);
        }
        if part.locked {
            flags.locked_parts.insert(part.id);
        }
    }
    for label in &project.labels {
        if !label.visible {
            flags.hidden_labels.insert(label.id);
        }
        if label.locked {
            flags.locked_labels.insert(label.id);
        }
    }
    for light in &project.lights {
        if !light.visible {
            flags.hidden_lights.insert(light.id);
        }
        if light.locked {
            flags.locked_lights.insert(light.id);
        }
    }
    walk(&project.layers, false, false, &mut flags);
    flags
}

/// The reference that identifies a tree node.
pub fn node_ref(node: &LayerNode) -> LayerRef {
    match node {
        LayerNode::Group { group } => LayerRef::Group { id: group.id },
        LayerNode::Part { id } => LayerRef::Part { id: *id },
        LayerNode::Label { id } => LayerRef::Label { id: *id },
        LayerNode::Light { id } => LayerRef::Light { id: *id },
    }
}

pub fn max_group_id(nodes: &[LayerNode]) -> u64 {
    fn walk(nodes: &[LayerNode], max: &mut u64) {
        for node in nodes {
            if let LayerNode::Group { group } = node {
                *max = (*max).max(group.id);
                walk(&group.children, max);
            }
        }
    }
    let mut max = 0;
    walk(nodes, &mut max);
    max
}

pub fn next_group_id(nodes: &[LayerNode]) -> u64 {
    max_group_id(nodes) + 1
}

fn collect_group_names(nodes: &[LayerNode], names: &mut HashSet<String>) {
    for node in nodes {
        if let LayerNode::Group { group } = node {
            names.insert(group.name.clone());
            collect_group_names(&group.children, names);
        }
    }
}

/// Returns the first unused "Group N" name in the tree.
pub fn next_group_name(nodes: &[LayerNode]) -> String {
    let mut names = HashSet::new();
    collect_group_names(nodes, &mut names);
    let mut n = 1u64;
    loop {
        let candidate = format!("Group {n}");
        if !names.contains(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

pub fn group_exists(nodes: &[LayerNode], id: u64) -> bool {
    nodes.iter().any(|node| match node {
        LayerNode::Group { group } => {
            group.id == id || group_exists(&group.children, id)
        }
        _ => false,
    })
}

pub fn find_group(nodes: &[LayerNode], id: u64) -> Option<&LayerGroup> {
    for node in nodes {
        if let LayerNode::Group { group } = node {
            if group.id == id {
                return Some(group);
            }
            if let Some(found) = find_group(&group.children, id) {
                return Some(found);
            }
        }
    }
    None
}

pub fn find_group_mut(nodes: &mut [LayerNode], id: u64) -> Option<&mut LayerGroup> {
    for node in nodes.iter_mut() {
        if let LayerNode::Group { group } = node {
            if group.id == id {
                return Some(group);
            }
            if let Some(found) = find_group_mut(&mut group.children, id) {
                return Some(found);
            }
        }
    }
    None
}

/// Recursively searches for the node identified by `target`.
pub fn find_node<'a>(nodes: &'a [LayerNode], target: &LayerRef) -> Option<&'a LayerNode> {
    for node in nodes {
        if &node_ref(node) == target {
            return Some(node);
        }
        if let LayerNode::Group { group } = node {
            if let Some(found) = find_node(&group.children, target) {
                return Some(found);
            }
        }
    }
    None
}

/// Returns the parent group id (None = root) and index of a node.
pub fn locate(nodes: &[LayerNode], target: &LayerRef) -> Option<(Option<u64>, usize)> {
    fn walk(
        nodes: &[LayerNode],
        parent: Option<u64>,
        target: &LayerRef,
    ) -> Option<(Option<u64>, usize)> {
        for (index, node) in nodes.iter().enumerate() {
            if &node_ref(node) == target {
                return Some((parent, index));
            }
            if let LayerNode::Group { group } = node {
                if let Some(found) = walk(&group.children, Some(group.id), target) {
                    return Some(found);
                }
            }
        }
        None
    }
    walk(nodes, None, target)
}

pub fn contains_ref(nodes: &[LayerNode], target: &LayerRef) -> bool {
    locate(nodes, target).is_some()
}

/// True when the subtree of group `root` contains a group with id `needle`
/// (including `root == needle`).
pub fn group_contains_group(nodes: &[LayerNode], root: u64, needle: u64) -> bool {
    fn node_has(node: &LayerNode, needle: u64) -> bool {
        match node {
            LayerNode::Group { group } => {
                group.id == needle || group.children.iter().any(|child| node_has(child, needle))
            }
            _ => false,
        }
    }
    fn walk(nodes: &[LayerNode], root: u64, needle: u64) -> bool {
        for node in nodes {
            if let LayerNode::Group { group } = node {
                if group.id == root {
                    return node_has(node, needle);
                }
                if walk(&group.children, root, needle) {
                    return true;
                }
            }
        }
        false
    }
    walk(nodes, root, needle)
}

/// Group ids from the outermost ancestor to the immediate parent of `target`.
pub fn ancestor_group_ids(nodes: &[LayerNode], target: &LayerRef) -> Vec<u64> {
    fn walk(nodes: &[LayerNode], path: &mut Vec<u64>, target: &LayerRef) -> bool {
        for node in nodes {
            if &node_ref(node) == target {
                return true;
            }
            if let LayerNode::Group { group } = node {
                path.push(group.id);
                if walk(&group.children, path, target) {
                    return true;
                }
                path.pop();
            }
        }
        false
    }
    let mut path = Vec::new();
    if walk(nodes, &mut path, target) {
        path
    } else {
        Vec::new()
    }
}

/// Every node reference in front-to-back tree order (a group before its children).
pub fn tree_refs(nodes: &[LayerNode]) -> Vec<LayerRef> {
    fn walk(nodes: &[LayerNode], out: &mut Vec<LayerRef>) {
        for node in nodes {
            out.push(node_ref(node));
            if let LayerNode::Group { group } = node {
                walk(&group.children, out);
            }
        }
    }
    let mut out = Vec::new();
    walk(nodes, &mut out);
    out
}

/// Removes a node (and its subtree, for a group) from the tree.
pub fn remove_node(nodes: &mut Vec<LayerNode>, target: &LayerRef) -> Option<LayerNode> {
    if let Some(index) = nodes.iter().position(|node| &node_ref(node) == target) {
        return Some(nodes.remove(index));
    }
    for node in nodes.iter_mut() {
        if let LayerNode::Group { group } = node {
            if let Some(found) = remove_node(&mut group.children, target) {
                return Some(found);
            }
        }
    }
    None
}

/// Inserts a node into `parent` (None = root) at `index`. The destination
/// group is expanded so the moved/created layer is visible in the panel.
pub fn insert_node(
    nodes: &mut Vec<LayerNode>,
    parent: Option<u64>,
    index: usize,
    node: LayerNode,
) -> Result<(), String> {
    match parent {
        None => {
            let index = index.min(nodes.len());
            nodes.insert(index, node);
            Ok(())
        }
        Some(id) => {
            let group = find_group_mut(nodes, id).ok_or_else(|| "Group not found".to_string())?;
            let index = index.min(group.children.len());
            group.children.insert(index, node);
            group.collapsed = false;
            Ok(())
        }
    }
}

fn subtree_matches_discriminant(
    nodes: &[LayerNode],
    kind: std::mem::Discriminant<LayerNode>,
) -> bool {
    nodes.iter().any(|node| {
        std::mem::discriminant(node) == kind
            || match node {
                LayerNode::Group { group } => subtree_matches_discriminant(&group.children, kind),
                _ => false,
            }
    })
}

/// Inserts a newly created item at the top of the matching default group (the
/// first root group that already contains the same kind, then a root group
/// named `default_name`), falling back to the top of the root list.
pub fn insert_new_item(project: &mut Project, node: LayerNode, default_name: &str) {
    let kind = std::mem::discriminant(&node);
    let mut target: Option<u64> = None;
    for root in &project.layers {
        if let LayerNode::Group { group } = root {
            if subtree_matches_discriminant(&group.children, kind) {
                target = Some(group.id);
                break;
            }
        }
    }
    if target.is_none() {
        for root in &project.layers {
            if let LayerNode::Group { group } = root {
                if group.name == default_name {
                    target = Some(group.id);
                    break;
                }
            }
        }
    }
    let _ = insert_node(&mut project.layers, target, 0, node);
}

/// Inserts a duplicate directly above its source node.
pub fn insert_above(project: &mut Project, source: &LayerRef, node: LayerNode) {
    if let Some((parent, index)) = locate(&project.layers, source) {
        let _ = insert_node(&mut project.layers, parent, index, node);
    } else {
        let _ = insert_node(&mut project.layers, None, 0, node);
    }
}

/// Builds the default "Parts", "Labels" and "Scene lights" groups. Label
/// children are reversed because array order is back-to-front while the panel
/// lists front-to-back.
pub fn default_groups(
    parts: &[Part],
    labels: &[Label],
    lights: &[Light],
    first_group_id: u64,
) -> Vec<LayerNode> {
    let parts_group = LayerGroup {
        id: first_group_id,
        group_type: GroupKind::Organize,
        name: "Parts".into(),
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children: parts.iter().map(|part| LayerNode::Part { id: part.id }).collect(),
    };
    let labels_group = LayerGroup {
        id: first_group_id + 1,
        group_type: GroupKind::Organize,
        name: "Labels".into(),
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children: labels
            .iter()
            .rev()
            .map(|label| LayerNode::Label { id: label.id })
            .collect(),
    };
    let lights_group = LayerGroup {
        id: first_group_id + 2,
        group_type: GroupKind::Organize,
        name: "Scene lights".into(),
        collapsed: false,
        visible: true,
        locked: false,
        color_tag: 0,
        children: lights.iter().map(|light| LayerNode::Light { id: light.id }).collect(),
    };
    vec![
        LayerNode::Group { group: parts_group },
        LayerNode::Group { group: labels_group },
        LayerNode::Group { group: lights_group },
    ]
}

fn collect_label_ids(nodes: &[LayerNode], out: &mut Vec<u64>) {
    for node in nodes {
        match node {
            LayerNode::Group { group } => collect_label_ids(&group.children, out),
            LayerNode::Label { id } => out.push(*id),
            _ => {}
        }
    }
}

/// Labels in draw order (back-to-front) following the layer tree.
pub fn labels_in_draw_order(project: &Project) -> Vec<&Label> {
    let mut ids = Vec::new();
    collect_label_ids(&project.layers, &mut ids);
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for id in ids.into_iter().rev() {
        if !seen.insert(id) {
            continue;
        }
        if let Some(label) = project.labels.iter().find(|label| label.id == id) {
            out.push(label);
        }
    }
    // Defensive: items absent from the tree stay in array order on top.
    for label in &project.labels {
        if seen.insert(label.id) {
            out.push(label);
        }
    }
    out
}

/// A project clone without hidden parts, labels or lights, used by Cycles
/// export so the eye toggle also removes layers from the baked output.
pub fn visible_project(project: &Project) -> Project {
    let flags = effective_flags(project);
    let mut visible = project.clone();
    visible.parts.retain(|part| !flags.hidden_parts.contains(&part.id));
    visible.lights.retain(|light| !flags.hidden_lights.contains(&light.id));
    visible.labels = labels_in_draw_order(project)
        .into_iter()
        .filter(|label| !flags.hidden_labels.contains(&label.id))
        .cloned()
        .collect();
    visible
}

/// Repairs a layer tree loaded from disk: repairs ids, drops duplicates and
/// dangling leaves, builds default groups for legacy projects, and places any
/// unrepresented items back on top.
pub fn normalize(project: &mut Project) {
    for part in &mut project.parts {
        part.color_tag = part.color_tag.min(MAX_COLOR_TAG);
    }
    for label in &mut project.labels {
        label.color_tag = label.color_tag.min(MAX_COLOR_TAG);
    }
    for light in &mut project.lights {
        light.color_tag = light.color_tag.min(MAX_COLOR_TAG);
    }

    let has_items = !project.parts.is_empty() || !project.labels.is_empty() || !project.lights.is_empty();
    if project.layers.is_empty() && has_items {
        project.layers = default_groups(&project.parts, &project.labels, &project.lights, 1);
        return;
    }

    let part_ids: HashSet<u64> = project.parts.iter().map(|part| part.id).collect();
    let label_ids: HashSet<u64> = project.labels.iter().map(|label| label.id).collect();
    let light_ids: HashSet<u64> = project.lights.iter().map(|light| light.id).collect();
    let mut seen_items: HashSet<(u8, u64)> = HashSet::new();
    let mut seen_groups: HashSet<u64> = HashSet::new();
    let mut next_group = max_group_id(&project.layers) + 1;
    sanitize_nodes(
        &mut project.layers,
        &part_ids,
        &label_ids,
        &light_ids,
        &mut seen_items,
        &mut seen_groups,
        &mut next_group,
        0,
    );

    let mut missing: Vec<LayerNode> = Vec::new();
    for part in &project.parts {
        if !seen_items.contains(&(b'p', part.id)) {
            seen_items.insert((b'p', part.id));
            missing.push(LayerNode::Part { id: part.id });
        }
    }
    for label in &project.labels {
        if !seen_items.contains(&(b'l', label.id)) {
            seen_items.insert((b'l', label.id));
            missing.push(LayerNode::Label { id: label.id });
        }
    }
    for light in &project.lights {
        if !seen_items.contains(&(b's', light.id)) {
            seen_items.insert((b's', light.id));
            missing.push(LayerNode::Light { id: light.id });
        }
    }
    for node in missing.into_iter().rev() {
        project.layers.insert(0, node);
    }
}

#[allow(clippy::too_many_arguments)]
fn sanitize_nodes(
    nodes: &mut Vec<LayerNode>,
    part_ids: &HashSet<u64>,
    label_ids: &HashSet<u64>,
    light_ids: &HashSet<u64>,
    seen_items: &mut HashSet<(u8, u64)>,
    seen_groups: &mut HashSet<u64>,
    next_group: &mut u64,
    depth: usize,
) {
    if depth > 32 {
        nodes.clear();
        return;
    }
    let old = std::mem::take(nodes);
    for node in old {
        match node {
            LayerNode::Group { mut group } => {
                if group.id == 0 || seen_groups.contains(&group.id) {
                    let mut id = (*next_group).max(1);
                    while id == 0 || seen_groups.contains(&id) {
                        id += 1;
                    }
                    *next_group = id + 1;
                    group.id = id;
                }
                seen_groups.insert(group.id);
                let trimmed: String = group.name.chars().take(80).collect();
                group.name = if trimmed.trim().is_empty() {
                    format!("Group {}", group.id)
                } else {
                    trimmed
                };
                group.color_tag = group.color_tag.min(MAX_COLOR_TAG);
                sanitize_nodes(
                    &mut group.children,
                    part_ids,
                    label_ids,
                    light_ids,
                    seen_items,
                    seen_groups,
                    next_group,
                    depth + 1,
                );
                nodes.push(LayerNode::Group { group });
            }
            LayerNode::Part { id } => {
                if part_ids.contains(&id) && seen_items.insert((b'p', id)) {
                    nodes.push(LayerNode::Part { id });
                }
            }
            LayerNode::Label { id } => {
                if label_ids.contains(&id) && seen_items.insert((b'l', id)) {
                    nodes.push(LayerNode::Label { id });
                }
            }
            LayerNode::Light { id } => {
                if light_ids.contains(&id) && seen_items.insert((b's', id)) {
                    nodes.push(LayerNode::Light { id });
                }
            }
        }
    }
}
