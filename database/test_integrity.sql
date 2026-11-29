BEGIN;
DO $$
DECLARE b uuid; r uuid; s uuid; i uuid; affected integer;
BEGIN
INSERT INTO businesses(name,slug) VALUES('CI business','ci-business') RETURNING id INTO b;
INSERT INTO rooms(business_id,name,ac,price_paise) VALUES(b,'AC Deluxe',true,200000) RETURNING id INTO r;
INSERT INTO customer_sessions(business_id,token_hash,customer_name,expires_at) VALUES(b,'ci-token','CI Guest',now()+interval '1 hour') RETURNING id INTO s;
INSERT INTO bookings(room_id,session_id,arrival,departure) VALUES(r,s,'2030-01-01','2030-01-03');
BEGIN
INSERT INTO bookings(room_id,session_id,arrival,departure) VALUES(r,s,'2030-01-02','2030-01-04');
RAISE EXCEPTION 'Overlapping booking incorrectly accepted';
EXCEPTION WHEN exclusion_violation THEN NULL;
END;
INSERT INTO bookings(room_id,session_id,arrival,departure) VALUES(r,s,'2030-01-03','2030-01-04');
INSERT INTO menu_items(business_id,name,price_paise,stock) VALUES(b,'Fried rice',15000,1) RETURNING id INTO i;
UPDATE menu_items SET stock=stock-1 WHERE id=i AND stock>=1;
UPDATE menu_items SET stock=stock-1 WHERE id=i AND stock>=1;
GET DIAGNOSTICS affected=ROW_COUNT;
IF affected<>0 THEN RAISE EXCEPTION 'Overselling guard failed'; END IF;
END $$;
ROLLBACK;
