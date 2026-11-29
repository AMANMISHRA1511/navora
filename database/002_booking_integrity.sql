CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap EXCLUDE USING gist (room_id WITH =, daterange(arrival,departure,'[)') WITH &&) WHERE (status IN ('reserved','confirmed','checked_in'));
CREATE INDEX IF NOT EXISTS orders_session_created_idx ON orders(session_id,created_at DESC);
CREATE INDEX IF NOT EXISTS menu_business_idx ON menu_items(business_id);
CREATE INDEX IF NOT EXISTS waiter_pending_idx ON waiter_requests(session_id,created_at) WHERE status='requested';
CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox_events(id) WHERE published_at IS NULL;
