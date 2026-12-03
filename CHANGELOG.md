# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Billing safety fixes

- Select published plan names with current-cycle terms and added features. Restore pending recovery per business, validate checkout destinations, and distinguish uncertain retry, definitive failure, and current-price review.
- Preview upgrade, downgrade, and cycle-switch quotes before confirmation; require explicit limit acknowledgement, support trial purchases, and disclose paid-through and UTC retention timing before cancellation.
- Separate an upgrade's current-period proration/end date from already-paid renewal coverage, and show the actual prepaid plan, cycle, and next charge in the quote.

### Planned

- Multi-language support
- Dark mode toggle
- Export reports (PDF/Excel)
- Barcode scanning
- Email notifications
- Advanced filtering and search
- Batch operations
- Mobile app version

## [0.1.0] - 2025-10-09

### Added

- Add v2 billing plan, payment, renewal, recovery, cancellation, invoice, and export
  journeys with generated OpenAPI contract coverage.

- Initial release of InventoryMS
- Cookie-based authentication system with secure HTTP-only cookies
- User registration and login with client-side validation
- Password strength validation (uppercase, lowercase, digits, special characters)
- Dashboard with real-time inventory statistics
- Inventory management with full CRUD operations
- Image upload functionality for inventory items
- Point of Sale (POS) system for quick sales transactions
- Analytics dashboard with visual insights
- Sales tracking and statistics
- Revenue analytics with charts
- Top-selling items analysis
- Modern UI built with React 18 and TypeScript
- Responsive design using TailwindCSS
- shadcn/ui component library integration
- React Router v6 for navigation
- Custom API hooks for data fetching
- Dynamic query and path parameter support
- Automatic error handling
- Request timeout management
- Recharts integration for data visualization
- Lucide React icons
- Environment configuration support
- ESLint configuration for code quality
- Vite build tool for fast development

### Security

- HTTP-only cookie authentication
- Client-side password validation
- Secure API communication with credentials
- CORS support for cross-origin requests
- Input validation and sanitization

### Documentation

- Comprehensive README with setup instructions
- Contributing guidelines (CONTRIBUTING.md)
- Code of Conduct (CODE_OF_CONDUCT.md)
- MIT License (LICENSE.md)
- Security policy (SECURITY.md)
- Pull request template
- Issue templates for bugs and feature requests
- API endpoint documentation
- Project structure overview

### Developer Experience

- TypeScript for type safety
- Hot module replacement with Vite
- ESLint for code linting
- Environment variable configuration
- Development and production build scripts
- Preview mode for production builds

---

## Release Notes Format

### Added

- New features

### Changed

- Changes in existing functionality

### Deprecated

- Soon-to-be removed features

### Removed

- Removed features

### Fixed

- Bug fixes

### Security

- Security improvements and fixes

---

[Unreleased]: https://github.com/maestro-00/InventoryMS/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/maestro-00/InventoryMS/releases/tag/v0.1.0
