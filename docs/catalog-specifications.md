# Catalog specifications

Use **Specification Templates** in Medusa Admin to edit the common, automation, and robotics templates. Use **Category specifications** on a category detail page to assign a template or inherit the nearest assignment. Product types belong to the primary subcategory. The presets match the PRD’s taxonomy handles and provide guidance for editing existing categories.

Use **Create product with specifications** in Products to enter a draft and upload images. Open the product details to configure pricing, variants, inventory, and sales channels. Use **Review and publish** in **Classification and specifications** to validate and publish the product. Existing products can use the same panel to adopt structured specifications.

## Data contract

The Admin extension uses the existing authenticated Medusa APIs. Store metadata holds the template library in `stalux_specification_templates`. Category metadata holds `stalux_specification_assignment`. The published product record carries `stalux_specifications`, version 1, with primary category IDs, ordered display sections, typed field values, filter hints, and ordered summary field IDs. Product display, card summaries, and filters use that saved snapshot. Republishing with the enhanced workflow applies current template definitions. Catalog reads revalidate every 60 seconds.

The enhanced workflow validates publication in the Admin UI. Enforcing these rules across native Medusa or API entry points and immediate storefront refresh after saves require service integration. Before rollout, verify round trips, permissions, publication, and image references against the target Medusa environment.
