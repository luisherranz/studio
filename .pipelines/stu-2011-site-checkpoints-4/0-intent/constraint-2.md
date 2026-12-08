---
target: spec
origin: issue STU-2011
---

# Constraint 2: Save nothing when nothing changed since the last checkpoint

When nothing changed since the last checkpoint, save nothing: the list keeps only the previous checkpoint. Reading "a checkpoint adds no data" as saving one that takes no space was too literal.
